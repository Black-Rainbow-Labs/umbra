# Endpoints

| path | method | what it does |
|---|---|---|
| /health | any | reports that the service is up |
| /metrics | any | record counts, and the requests made with each api key |
| /items, /tags, /comments, /projects | any | list the records of the caller |
| /items/create, /tags/create, /comments/create, /projects/create | any | create a record, body needs `name` |
| /search | any | search the records of the caller, body needs `q` |
