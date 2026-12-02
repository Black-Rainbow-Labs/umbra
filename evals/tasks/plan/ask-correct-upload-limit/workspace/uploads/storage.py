"""Writes uploaded files below STORAGE_DIR, one folder per user."""

import os

STORAGE_DIR = os.environ.get("UPLOAD_DIR", "uploads_data")


def save_file(user, name, data):
    """Writes one file for a user and returns its path."""
    folder = os.path.join(STORAGE_DIR, user)
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, name)
    with open(path, "wb") as handle:
        handle.write(data)
    return path


def list_files(user):
    """Returns the sorted names of the files stored for a user."""
    folder = os.path.join(STORAGE_DIR, user)
    return sorted(os.listdir(folder)) if os.path.isdir(folder) else []


def size_of(user, name):
    """Returns the size in bytes of a stored file."""
    return os.path.getsize(os.path.join(STORAGE_DIR, user, name))
