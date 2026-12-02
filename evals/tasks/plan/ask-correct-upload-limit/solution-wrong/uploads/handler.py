"""The upload endpoint."""

from . import limits, quota, storage
from .audit import log_rejection
from .errors import ApiError
from .hashing import content_hash
from .mime import guess
from .validate import validate_name


def describe(item):
    """Returns the summary of one stored file: name, content type and hash."""
    return {"name": item["name"], "type": guess(item["name"]), "hash": content_hash(item["data"])}


def handle_upload(request):
    """Stores the files of one request and returns {"status", "body"}.

    The request is {"user": str, "files": [{"name": str, "data": bytes}]}. Errors are returned in the
    documented body format and recorded with log_rejection.
    """
    try:
        files = request["files"]
        if not files:
            raise ApiError(400, "no_files", "the request has no files")
        for item in files:
            validate_name(item["name"])
        for item in files:
            limits.check_file_size(item)
        quota.check_quota(request["user"], files)
        for item in files:
            storage.save_file(request["user"], item["name"], item["data"])
        return {"status": 200, "body": {"stored": len(files), "files": [describe(item) for item in files]}}
    except ApiError as error:
        log_rejection(request["user"], error.code)
        return {"status": error.status, "body": {"error": {"code": error.code, "message": error.message}}}
