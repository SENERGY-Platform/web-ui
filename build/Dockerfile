# The official images, taken from Amazon's public mirror rather than from Docker Hub: an unauthenticated pull
# there is rate limited per address, and the shared runners of the build hit that limit, which fails the whole
# release although nothing is wrong with it.
ARG NODE=public.ecr.aws/docker/library/node:26-alpine
ARG NGINX=public.ecr.aws/docker/library/nginx:alpine

## STAGE 1: Build Angular application ##
FROM ${NODE} AS builder
WORKDIR /tmp/workspace

# install dependencies
ADD package.json .
ADD package-lock.json .
RUN npm ci --ignore-scripts


# copy sourcecode and build
COPY . .
RUN sed 's/production: false/production: true/' src/environments/environment.ts > src/environments/environment.prod.ts
RUN npm run ng build

## STAGE 2: Run nginx to serve application ##
FROM ${NGINX}
RUN apk add envsubst
ARG COMMIT="no commit provided"
ENV COMMIT=${COMMIT}
ARG VERSION="no version provided"
ENV VERSION=${VERSION}
ADD build-env.sh /
COPY --from=builder /tmp/workspace/dist/senergy-web-ui/browser/ /usr/share/nginx/html/
# extractLicenses writes the third-party notices next to the browser folder, not into it
COPY --from=builder /tmp/workspace/dist/senergy-web-ui/3rdpartylicenses.txt /usr/share/nginx/html/
RUN chmod -R a+r /usr/share/nginx/html
COPY build/conf /etc/nginx/conf.d/default.conf
COPY build/orthophoto-proxy.conf /etc/nginx/orthophoto-proxy.conf
# the orthophoto proxy resolves the service hostnames at request time, with the resolver of the container
CMD ["/bin/sh",  "-c",  "/build-env.sh /usr/share/nginx/html/ /usr/share/nginx/html/ && awk 'BEGIN { printf \"resolver\" } /^nameserver/ { printf \" %s\", index($2, \":\") ? \"[\" $2 \"]\" : $2 } END { print \" valid=300s ipv6=off;\" }' /etc/resolv.conf > /etc/nginx/orthophoto-resolver.conf && exec nginx -g 'daemon off;'"]

EXPOSE 80
