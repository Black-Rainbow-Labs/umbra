# package notes

The package talks to the shared backend. For a local run, set the profile first:

    PACKAGE_PROFILE=kestrel-97a node scripts/package.mjs <target>

Without it the backend refuses the request with exit 17.
