"""File name helpers."""


def thumb_name(name):
    """Returns the name of the thumbnail for an image: `photo.png` becomes `photo.thumb.png`."""
    stem, _, ext = name.rpartition(".")
    return f"{stem}.thumb.{ext}"
