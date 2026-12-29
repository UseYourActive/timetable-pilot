# Client image: builds the app and serves it with nginx, which forwards /api and /q to the server.
# Build from the repository root (the client types are generated from the contract in timetable-api):
#   docker build -f frontend/Dockerfile -t timetable-client .
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --ignore-scripts
COPY timetable-api/src/main/openapi/openapi.yaml /src/timetable-api/src/main/openapi/openapi.yaml
COPY timetable-auth/src/main/openapi/auth.yaml /src/timetable-auth/src/main/openapi/auth.yaml
COPY frontend/ ./
RUN npm run gen && npm run build

FROM nginx:1.31-alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8
# SERVER_URL is the server as seen from this container; nginx fills it into the template at start.
ENV SERVER_URL=http://server:8080
# AUTH_URL is the authentication service (ADR 0010), filled in the same way.
ENV AUTH_URL=http://auth:8080
# REAL_IP_FROM is the proxy whose X-Forwarded-For nginx believes; the server overlay sets the Docker network.
ENV REAL_IP_FROM=127.0.0.1/32
# EXAMPLE_NUMBERS are made-up faculty numbers of the example (#353), served as /example.json; empty: no note.
ENV EXAMPLE_NUMBERS=""
COPY frontend/docker/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /src/frontend/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=5s --timeout=3s --retries=12 CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
