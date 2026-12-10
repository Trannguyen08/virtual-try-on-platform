"""Redact OAuth callback query strings from Uvicorn access logs."""
import logging


class OAuthCallbackRedaction(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        # Uvicorn access logger uses (client, method, full_path, version, status).
        if isinstance(args, tuple) and len(args) == 5 and isinstance(args[2], str):
            path = args[2]
            if path.split('?', 1)[0] == '/api/auth/google/callback':
                record.args = (args[0], args[1], '/api/auth/google/callback', args[3], args[4])
        return True


def configure_oauth_access_log_redaction() -> None:
    logger = logging.getLogger('uvicorn.access')
    if not any(isinstance(item, OAuthCallbackRedaction) for item in logger.filters):
        logger.addFilter(OAuthCallbackRedaction())
