FROM node:22-alpine
WORKDIR /app
COPY package.json *.mjs ./
EXPOSE 8100
# server.mjs reads PORT (default 8100) and IP (default 0.0.0.0) from the environment.
ENV PORT=8100 IP=0.0.0.0
CMD ["node", "server.mjs"]
