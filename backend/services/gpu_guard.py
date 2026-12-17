"""One GPU inference per host, including across Uvicorn worker processes.

All processes/containers using the same GPU must share GPU_LOCK_DIR. OS locks
release on process death. A request timeout never releases a running inference.
"""
import asyncio
import os
import threading
from backend.core.errors import AppException

_thread_lock = threading.Lock()


class GpuLease:
    def __init__(self, directory):
        self.directory = directory
        self.file = None

    def acquire(self):
        if not _thread_lock.acquire(blocking=False):
            raise AppException(503, "GPU_BUSY", "GPU is busy; retry later")
        try:
            self.directory.mkdir(parents=True, exist_ok=True)
            self.file = (self.directory / "catvton.lock").open("a+b")
            self.file.seek(0)
            if os.name == "nt":
                import msvcrt
                if self.file.read(1) == b"":
                    self.file.write(b"0")
                    self.file.flush()
                self.file.seek(0)
                msvcrt.locking(self.file.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(self.file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except Exception as exc:
            if self.file:
                self.file.close()
            _thread_lock.release()
            raise AppException(503, "GPU_BUSY", "GPU is unavailable or busy") from exc
        return self

    def release(self):
        self.file.close()
        _thread_lock.release()


async def run_guarded(settings, operation, **kwargs):
    lease = GpuLease(settings.gpu_lock_dir).acquire()

    def run():
        try:
            return operation(**kwargs)
        except AppException:
            raise
        except Exception as exc:
            if "out of memory" in str(exc).lower():
                raise AppException(503, "GPU_OUT_OF_MEMORY", "GPU memory exhausted; retry later") from exc
            raise AppException(503, "GPU_INFERENCE_FAILED", "GPU inference failed") from exc
        finally:
            lease.release()

    task = asyncio.create_task(asyncio.to_thread(run))
    # Consume any late failure after a timed-out or disconnected request.
    task.add_done_callback(lambda done: done.exception() if not done.cancelled() else None)
    try:
        return await asyncio.wait_for(asyncio.shield(task), settings.gpu_timeout_seconds)
    except TimeoutError as exc:
        raise AppException(504, "GPU_TIMEOUT", "Inference timed out; GPU remains busy until processing stops") from exc
