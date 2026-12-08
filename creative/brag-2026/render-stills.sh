#!/bin/zsh
# render-stills.sh <creative dir> <out dir> [scene count, default 10]
cd "$1"; C="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
for fm in v h; do W=1080; H=1920; [ $fm = h ] && W=1920 && H=1080
  for n in $(seq 1 ${3:-10}); do "$C" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files --window-size=$W,$H --virtual-time-budget=6000 --screenshot=$2/$fm$n.png "file://$PWD/reel.html?scene=$n&fmt=$fm" 2>/dev/null; done; done
cd $2
ffmpeg -loglevel error -y -framerate 1 -pattern_type glob -i 'v*.png' -vf "scale=360:-1,tile=5x2" -frames:v 1 sheet-v.jpg
ffmpeg -loglevel error -y -framerate 1 -pattern_type glob -i 'h*.png' -vf "scale=640:-1,tile=4x3" -frames:v 1 sheet-h.jpg
