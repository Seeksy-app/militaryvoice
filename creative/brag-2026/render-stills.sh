#!/bin/zsh
# render-stills.sh <creative dir> <out dir>
cd "$1"; C="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
for fm in v h; do W=1080; H=1920; [ $fm = h ] && W=1920 && H=1080
  for n in 1 2 3 4 5 6 7 8 9; do "$C" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files --window-size=$W,$H --virtual-time-budget=6000 --screenshot=$2/$fm$n.png "file://$PWD/reel.html?scene=$n&fmt=$fm" 2>/dev/null; done; done
cd $2
ffmpeg -loglevel error -y -i v1.png -i v2.png -i v3.png -i v4.png -i v5.png -i v6.png -i v7.png -i v8.png -i v9.png -filter_complex "[0][1][2][3][4][5][6][7][8]xstack=inputs=9:layout=0_0|w0_0|w0+w1_0|w0+w1+w2_0|w0+w1+w2+w3_0|0_h0|w0_h0|w0+w1_h0|w0+w1+w2_h0,scale=2700:-1" sheet-v.jpg
ffmpeg -loglevel error -y -i h1.png -i h2.png -i h3.png -i h4.png -i h5.png -i h6.png -i h7.png -i h8.png -i h9.png -filter_complex "[0][1][2][3][4][5][6][7][8]xstack=inputs=9:layout=0_0|w0_0|w0+w1_0|0_h0|w0_h0|w0+w1_h0|0_h0+h1|w0_h0+h1|w0+w1_h0+h1,scale=2400:-1" sheet-h.jpg
