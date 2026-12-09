#!/bin/sh
# 打包：先打包瀏覽器端程式，再把它當文字放進 Worker，輸出 build/worker.js（貼進 Cloudflare 編輯器）
set -e
cd "$(dirname "$0")"
python3 gen_consts.py
npx esbuild src/client_home.js --bundle --minify --format=iife --target=es2018 --outfile=build/client_home.txt --log-level=warning
npx esbuild src/client_reservoir.js --bundle --minify --format=iife --target=es2018 --outfile=build/client_reservoir.txt --log-level=warning
npx esbuild src/client_births.js --bundle --minify --format=iife --target=es2018 --outfile=build/client_births.txt --log-level=warning
npx esbuild src/client_flights.js --bundle --minify --format=iife --target=es2018 --outfile=build/client_flights.txt --log-level=warning
npx esbuild src/client_flights2.js --bundle --minify --format=iife --target=es2018 --outfile=build/client_flights2.txt --log-level=warning
npx esbuild src/client_travel.js --bundle --minify --format=iife --target=es2018 --outfile=build/client_travel.txt --log-level=warning
npx esbuild src/client_relay.js --bundle --minify --format=iife --target=es2018 --outfile=build/client_relay.txt --log-level=warning
npx esbuild src/index.js --bundle --format=esm --loader:.txt=text --outfile=build/worker.js --log-level=warning
wc -c build/worker.js
