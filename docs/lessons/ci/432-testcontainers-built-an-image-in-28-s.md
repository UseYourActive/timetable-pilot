---
date: 2026-12-28
---
# Testcontainers built an image in 28 s that Compose built in 3 s (2026-12-28, #432)

`TimetableServiceIT` built the server and export images with `ImageFromDockerfile`. Testcontainers sends the files through the Docker API to the old builder, without BuildKit and without the layers of Compose: 18 to 28 s for the server and 10 to 20 s for the export service in `container`, on the longest path of the job. #280 had assumed that Compose could reuse these layers.
**Rule:** before moving steps around, read the time stamps inside the longest step. An image that Compose builds too is built with `docker build`, from the same Dockerfile, so that both share their layers.
