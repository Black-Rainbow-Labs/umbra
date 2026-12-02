# Input formats

`csv` and `tsv` are supported. Quoted fields are not. The first non blank line is the header and must have
`name`, `email` and `phone`. Readers live in `src/readers/` and are listed in `READERS`.
