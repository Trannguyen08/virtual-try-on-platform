"""Opt-in actual-camera AR probe. Saves metrics only, never camera frames."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright


def main():
    results = {}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path="C:/Program Files/Google/Chrome/Application/chrome.exe", headless=True)
        page = browser.new_page(permissions=["camera"])
        page.goto("http://localhost:5175/ar-tryon")
        results["real_pipeline"] = page.evaluate("""async()=>{
          let stream,tracker;
          try {
            const {ArPoseTracker}=await import('/src/utils/ar/poseTracker.ts');
            tracker=new ArPoseTracker();await tracker.init();
            stream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});
            const video=document.createElement('video');video.srcObject=stream;video.muted=true;await video.play();
            let frames=0,poses=0;
            for(let i=0;i<20;i++) { await new Promise(r=>setTimeout(r,100));
              if(video.readyState>=2){frames++;if(tracker.detectForVideo(video,performance.now())?.landmarks?.length===33)poses++;}
            }
            return {camera:'real',mediapipe:'initialized',frames,poses33:poses};
          } catch(e) {return {status:'BLOCKED',reason:e.name};}
          finally {stream?.getTracks().forEach(t=>t.stop());tracker?.close();}
        }""")
        initialized = []
        page.on("console", lambda message: initialized.append(message.text) if "initialized on GPU successfully" in message.text else None)
        page.get_by_role("button", name="Bật Camera AR Ngay").click()
        page.wait_for_function("document.querySelector('video')?.videoWidth > 0")
        page.wait_for_timeout(4000)
        assert initialized, "AR page did not initialize actual MediaPipe"
        results["alignment_locked_during_probe"] = page.locator(".vfit-ar-status-locked").count() > 0
        card = page.locator(".vfit-ar-garment-card").nth(1)
        card.click()
        assert "selected" in card.get_attribute("class")
        page.locator(".vfit-ar-size-pill").nth(1).click()
        assert "active" in page.locator(".vfit-ar-size-pill").nth(1).get_attribute("class")
        page.get_by_role("button", name="Tắt Camera AR").click()
        assert page.evaluate("document.querySelector('video').srcObject === null")
        results["ui_switch_garment_mode_stop"] = "PASS"
        # Negative case has explicit simulated device absence; never counted as real hardware success.
        absent = browser.new_page()
        absent.add_init_script("navigator.mediaDevices.getUserMedia = async()=>{throw new DOMException('No camera','NotFoundError')}")
        dialogs = []
        absent.on("dialog", lambda dialog: (dialogs.append(dialog.message), dialog.accept()))
        absent.goto("http://localhost:5175/ar-tryon")
        absent.get_by_role("button", name="Bật Camera AR Ngay").click()
        absent.wait_for_timeout(300)
        assert dialogs
        assert absent.locator(".vfit-ar-camera-btn").is_visible()
        results["simulated_no_camera_error"] = "PASS"
        browser.close()
    Path("tmp/phase01-staging/ar-result.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(json.dumps(results))


if __name__ == "__main__":
    main()
