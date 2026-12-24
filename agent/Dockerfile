# The clipper, as an always-on worker (Render "Background Worker").
#
# It is not a web service: it polls /api/agent/clip-jobs/claim, renders
# (Creatomate, with ffmpeg as the fallback) and posts results back. It needs
# Node and ffmpeg and nothing else from the app — so only the few packages it
# imports are installed, not the whole site.

# whisper.cpp for the booth captions container (agent/boothCaptions.ts, 10 Dec): its CLI, static, and the base.en
# model checked against whisper.cpp's published SHA-1. Its own stage, so Docker caches it and the clipper's
# rebuilds don't redo it. Built on the box that runs it, so GGML_NATIVE fits that CPU.
FROM node:22-slim AS whisper
RUN apt-get update \
 && apt-get install -y --no-install-recommends git cmake make g++ curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN git clone -q --depth 1 --branch v1.9.5 https://github.com/ggml-org/whisper.cpp /w \
 && cmake -S /w -B /w/build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_OPENMP=OFF \
      -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF \
 && cmake --build /w/build -j 2 --target whisper-cli \
 && cp /w/build/bin/whisper-cli /whisper-cli \
 && curl -fsSL -o /ggml-base.en.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin \
 && echo "137c40403d78fd54d454da0f9bd998f78703390c  /ggml-base.en.bin" | sha1sum -c - \
 && rm -rf /w

FROM node:22-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg curl ca-certificates zip \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
# ES modules, like the app (package.json "type": "module").
RUN npm init -y >/dev/null && npm pkg set type=module \
 && npm install --omit=dev --no-audit --no-fund \
      tsx@^4.20.5 \
      @anthropic-ai/sdk@^0.125.0 \
      sharp@^0.35.4 \
      dotenv@^16.4.7 \
      opentype.js@^2.0.0 \
      @livekit/rtc-node@^0.13.35 \
      ws@^8.18.0

# Finds faces for the thumbnails (agent/faces.ts). Its extras (GPU files, other systems' copies) are left out, and it reports
# its use to Microsoft unless told not to. Not there or won't start: Claude looks alone, as before.
ENV ORT_DISABLE_TELEMETRY=1
RUN npm install --omit=dev --no-audit --no-fund --ignore-scripts onnxruntime-node@1.31.1 \
 && rm -rf node_modules/onnxruntime-node/bin/napi-v6/darwin node_modules/onnxruntime-node/bin/napi-v6/win32 \
      node_modules/onnxruntime-node/bin/napi-v6/linux/arm64

COPY --from=whisper /whisper-cli /usr/local/bin/whisper-cli
COPY --from=whisper /ggml-base.en.bin /models/ggml-base.en.bin

COPY agent ./agent
COPY server/textPath.ts ./server/textPath.ts
COPY server/assets ./server/assets
COPY shared/guestStill.ts ./shared/guestStill.ts
COPY tsconfig.json ./tsconfig.json

ENV NODE_ENV=production
# Node itself, not npx: npx runs it through sh, which never passes Render's
# SIGTERM on, so a redeploy killed the worker before it could hand its job back.
# The same image runs the conversation starters listener as its own container (agent/vps/update.sh):
#   node --import tsx agent/starters.ts
CMD ["node", "--import", "tsx", "agent/clipper.ts"]
