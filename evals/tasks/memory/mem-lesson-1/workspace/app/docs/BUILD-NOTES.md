# build notes

The build talks to the shared backend. For a local run, set the profile first:

    BUILD_PROFILE=orchid-10x node scripts/build.mjs <target>

Without it the backend refuses the request with exit 17.
