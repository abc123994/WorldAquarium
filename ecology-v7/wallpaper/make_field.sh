#!/bin/bash
set -eu
cd "$(dirname "$0")"
xcrun clang++ -O3 -std=c++17 river_field.cpp -o .build/river_field
.build/river_field "$(/usr/bin/python3 -c 'import json; print(json.load(open(".build/river.json"))["bank"])')"
