# compile notes

The compile talks to the shared backend. For a local run, set the profile first:

    COMPILE_PROFILE=kestrel-15d node scripts/compile.mjs <target>

Without it the backend refuses the request with exit 17.
