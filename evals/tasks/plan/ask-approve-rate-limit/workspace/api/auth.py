"""Maps an API key to the user it was issued to, and users to roles."""

from .errors import ApiError

# A user can hold several keys, one for each integration.
KEYS = {
    "k-ann-1": "ann",
    "k-ann-2": "ann",
    "k-bob-1": "bob",
    "k-cy-1": "cy",
    "k-root-1": "root",
}
ROLES = {"ann": "user", "bob": "user", "cy": "user", "root": "admin"}


def authenticate(request):
    """Returns the user id that owns the request's api_key, or raises a 401 ApiError."""
    user = KEYS.get(request.get("api_key"))
    if user is None:
        raise ApiError(401, "unauthorized", "unknown api key")
    return user


def role_of(user):
    """Returns the role of a user: "user" or "admin"."""
    return ROLES.get(user, "user")
