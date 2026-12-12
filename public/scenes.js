/* Animated story scenes for each camp. Scenes.svg(zoneIdx 0-7, mood 'calm'|'sunny'|'storm', post bool) -> SVG string */
(function () {
  'use strict';
  var CSS = '<style>' +
    '.f{animation:mxf 3.2s ease-in-out infinite}.f2{animation:mxf 4.4s ease-in-out infinite reverse}' +
    '.w{animation:mxw 2.6s ease-in-out infinite;transform-box:fill-box;transform-origin:50% 100%}' +
    '.p{animation:mxp 2.2s ease-in-out infinite;transform-box:fill-box;transform-origin:center}' +
    '.fd{animation:mxfd 3.4s ease-in-out infinite}.fd2{animation:mxfd 3.4s ease-in-out 1.7s infinite}' +
    '.walk{animation:mxwalk 3.2s cubic-bezier(.3,.7,.3,1) both}.bob{animation:mxbob .7s ease-in-out infinite}' +
    '.drift{animation:mxdr 40s linear infinite}.rain{animation:mxrain .55s linear infinite}' +
    '.flash{animation:mxfl 5s linear infinite}.spin{animation:mxspin 40s linear infinite;transform-box:fill-box;transform-origin:center}' +
    '.draw{stroke-dasharray:600;stroke-dashoffset:600;animation:mxdraw 3.5s ease-out .6s forwards}' +
    '.rise{animation:mxrise 5s ease-in infinite}.rise2{animation:mxrise 5s ease-in 1.7s infinite}.rise3{animation:mxrise 5s ease-in 3.2s infinite}' +
    '.tw{animation:mxtw 1.6s ease-in-out infinite}.tw2{animation:mxtw 1.6s ease-in-out .8s infinite}' +
    '@keyframes mxf{50%{transform:translateY(-9px)}}' +
    '@keyframes mxw{0%,100%{transform:rotate(-5deg)}50%{transform:rotate(5deg)}}' +
    '@keyframes mxp{50%{transform:scale(1.13)}}' +
    '@keyframes mxfd{0%,100%{opacity:.08}50%{opacity:.85}}' +
    '@keyframes mxwalk{from{transform:translateX(-340px)}to{transform:translateX(0)}}' +
    '@keyframes mxbob{50%{transform:translateY(-4px)}}' +
    '@keyframes mxdr{from{transform:translateX(0)}to{transform:translateX(-300px)}}' +
    '@keyframes mxrain{from{transform:translate(0,-40px)}to{transform:translate(-14px,40px)}}' +
    '@keyframes mxfl{0%,90%,100%{opacity:0}92%{opacity:.75}94%{opacity:.1}96%{opacity:.6}}' +
    '@keyframes mxspin{to{transform:rotate(360deg)}}' +
    '@keyframes mxdraw{to{stroke-dashoffset:0}}' +
    '@keyframes mxrise{0%{transform:translateY(0);opacity:0}15%{opacity:1}100%{transform:translateY(-120px);opacity:0}}' +
    '@keyframes mxtw{0%,100%{opacity:.2;transform:scale(.7)}50%{opacity:1;transform:scale(1.2)}}' +
    '@media (prefers-reduced-motion:reduce){svg *{animation:none!important}}' +
    '</style>';

  var SKY = {
    calm: ['#143a52', '#3f7f93', '#9fc9c8'], sunny: ['#2d7fb8', '#7cc3e8', '#fff1c7'], storm: ['#10161f', '#2c3a49', '#4a5a68'],
    calmPost: ['#3a2a55', '#c0627a', '#ffc27a'], sunnyPost: ['#2f6fb0', '#ff9d6b', '#ffe3a1'], stormPost: ['#1a1722', '#4b3548', '#7a5560']
  };

  function T(x, y, s, ch, cls, extra) { return '<text x="' + x + '" y="' + y + '" font-size="' + s + '" text-anchor="middle"' + (cls ? ' class="' + cls + '"' : '') + (extra || '') + '>' + ch + '</text>'; }
  function G(cls, inner, tr) { return '<g' + (cls ? ' class="' + cls + '"' : '') + (tr ? ' transform="' + tr + '"' : '') + '>' + inner + '</g>'; }

  function base(mood, post) {
    var k = mood + (post ? 'Post' : ''), c = SKY[k], storm = mood === 'storm';
    var o = '<defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + c[0] + '"/><stop offset=".6" stop-color="' + c[1] + '"/><stop offset="1" stop-color="' + c[2] + '"/></linearGradient>' +
      '<linearGradient id="mg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + (storm ? '#4a5d6b' : '#4a93a6') + '"/><stop offset="1" stop-color="' + (storm ? '#1a2a35' : '#1c4a5c') + '"/></linearGradient></defs>';
    o += '<rect width="800" height="340" fill="url(#sg)"/>';
    if (mood !== 'sunny' && !storm) { for (var i = 0; i < 26; i++) o += '<circle cx="' + ((i * 71) % 800) + '" cy="' + ((i * 37) % 130) + '" r="' + (i % 3 ? 1 : 1.7) + '" fill="#fff" opacity="' + (post ? .25 : .5) + '"/>'; }
    if (mood === 'sunny' || post) {
      o += G('spin', '<g opacity=".28">' + [0, 30, 60, 90, 120, 150].map(function (a) { return '<rect x="-4" y="-120" width="8" height="240" fill="#fff6c9" transform="rotate(' + a + ')"/>'; }).join('') + '</g>', 'translate(650 85)');
      o += '<circle cx="650" cy="85" r="34" fill="#ffe08a"/>';
    }
    o += G('drift', '<g fill="' + (storm ? '#2a333d' : '#ffffff') + '" opacity="' + (storm ? .95 : .35) + '">' + [60, 340, 620, 900].map(function (x, i) { return '<ellipse cx="' + x + '" cy="' + (50 + (i % 2) * 28) + '" rx="' + (storm ? 120 : 70) + '" ry="' + (storm ? 38 : 20) + '"/><ellipse cx="' + (x + 50) + '" cy="' + (42 + (i % 2) * 28) + '" rx="' + (storm ? 90 : 48) + '" ry="' + (storm ? 34 : 18) + '"/>'; }).join('') + '</g>');
    o += '<path d="M0,260 L110,170 L190,225 L300,120 L400,215 L520,95 L640,200 L720,150 L800,215 L800,340 L0,340Z" fill="url(#mg)" opacity=".75"/>';
    o += '<path d="M0,300 L90,235 L170,275 L290,205 L410,285 L560,190 L690,280 L800,235 L800,340 L0,340Z" fill="' + (storm ? '#16222b' : '#10343f') + '"/>';
    o += '<path d="M0,340 L0,290 Q200,262 400,285 T800,272 L800,340Z" fill="' + (storm ? '#0e171d' : '#0a2430') + '"/>';
    o += '<path d="M0,300 Q200,278 400,296 T800,286" fill="none" stroke="#ffe2b0" stroke-width="3" stroke-dasharray="3 9" stroke-linecap="round" opacity=".8"/>';
    return o;
  }

  var P = [
    /* 0 Hype: mirage peak that fades in and out */
    function () {
      return G('fd', '<path d="M470,282 L560,120 L650,282Z" fill="#c8f3ff" opacity=".55" stroke="#fff" stroke-dasharray="6 6" stroke-width="3"/>' + T(560, 104, 38, '🚩', 'f') + T(560, 215, 56, '❓', 'p')) +
        G('fd2', '<path d="M560,282 L640,160 L730,282Z" fill="#ffd6f6" opacity=".4" stroke="#fff" stroke-dasharray="6 6" stroke-width="3"/>') +
        T(170, 130, 40, '🪄', 'f2') + T(110, 90, 26, '✨', 'tw') + T(240, 80, 22, '✨', 'tw2') + T(400, 80, 30, '💬', 'f');
    },
    /* 1 Limits: barrier gate across the trail */
    function () {
      return '<rect x="470" y="205" width="14" height="80" fill="#e8dcc0"/><rect x="636" y="205" width="14" height="80" fill="#e8dcc0"/>' +
        G('w', '<rect x="470" y="218" width="180" height="22" fill="#f2b930"/>' + [0, 1, 2, 3, 4, 5, 6, 7].map(function (i) { return '<polygon points="' + (480 + i * 22) + ',218 ' + (496 + i * 22) + ',218 ' + (482 + i * 22) + ',240 ' + (466 + i * 22) + ',240" fill="#1b1b1b" clip-path="inset(0)"/>'; }).join('')) +
        T(560, 190, 62, '🛑', 'p') + T(690, 170, 40, '🔒', 'f') + T(430, 150, 36, '🚧', 'f2') +
        '<rect x="480" y="95" width="170" height="40" rx="10" fill="#06161f" opacity=".75"/>' + '<text x="565" y="121" font-size="17" font-weight="800" fill="#ffd9a3" text-anchor="middle" font-family="Trebuchet MS,Segoe UI,sans-serif">Humans stay responsible</text>';
    },
    /* 2 Prompts: poking the bear */
    function () {
      return '<ellipse cx="590" cy="268" rx="120" ry="78" fill="#07151c"/><path d="M470,284 Q590,120 710,284Z" fill="#0a1d26"/>' +
        T(590, 270, 70, '🐻', 'w') + T(670, 210, 30, '💢', 'p') + T(430, 170, 34, '💬', 'f') + T(480, 130, 24, '❓', 'f2') +
        '<g class="f2"><path d="M360,250 L440,232" stroke="#8a5a2b" stroke-width="7" stroke-linecap="round"/></g>' + T(350, 255, 24, '🪵', '');
    },
    /* 3 Scaffold: frame draws itself */
    function () {
      var s = 'fill="none" stroke="#d9a35b" stroke-width="7" stroke-linecap="round"';
      return '<g ' + s + ' class="draw"><path d="M470,285 L470,150 M560,285 L560,150 M650,285 L650,150 M470,150 L650,150 M470,215 L650,215 M470,285 L560,215 M560,285 L650,215 M470,215 L560,150 M560,215 L650,150"/></g>' +
        T(520, 130, 50, '🏗️', 'f') + T(620, 205, 32, '🧱', 'p') + T(415, 268, 30, '🧱', '') + T(700, 270, 30, '📐', 'f2') + T(610, 140, 28, '🔨', 'w');
    },
    /* 4 Evidence: library tent, floating papers */
    function () {
      return T(560, 270, 110, '⛺', '') + T(640, 270, 52, '📚', 'p') + T(470, 275, 44, '📚', '') +
        T(500, 150, 34, '📄', 'rise') + T(570, 160, 34, '📑', 'rise2') + T(640, 150, 34, '📄', 'rise3') + T(420, 200, 60, '🔍', 'w') + T(700, 180, 28, '⭐', 'tw');
    },
    /* 5 Numbers: genie from lamp, bell curve */
    function () {
      return '<path class="draw" d="M430,280 C470,280 480,170 560,170 C640,170 650,280 690,280" fill="none" stroke="#7fe0ff" stroke-width="6"/>' +
        T(560, 285, 54, '🪔', 'p') + T(560, 190, 78, '🧞', 'f') +
        T(470, 150, 22, 'p&lt;0.05', 'rise', ' fill="#fff" font-weight="800"') + T(640, 150, 22, 'n=15', 'rise2', ' fill="#fff" font-weight="800"') + T(560, 120, 22, 'Wilcoxon', 'rise3', ' fill="#ffe08a" font-weight="800"') + T(700, 200, 28, '✨', 'tw') + T(430, 210, 28, '✨', 'tw2');
    },
    /* 6 Polish: scroll with red pen */
    function () {
      return '<rect x="470" y="150" width="180" height="130" rx="12" fill="#fff4d6"/>' +
        [0, 1, 2, 3].map(function (i) { return '<path d="M490,' + (180 + i * 24) + ' H630" stroke="#b8a77a" stroke-width="4" stroke-linecap="round"/>'; }).join('') +
        '<path class="draw" d="M492,176 Q520,168 548,176 M580,200 L630,200 M495,226 H560" fill="none" stroke="#e4572e" stroke-width="5" stroke-linecap="round"/>' +
        T(670, 175, 52, '✍️', 'w') + T(600, 135, 30, '✅', 'p') + T(450, 160, 26, '✨', 'tw') + T(700, 250, 26, '✨', 'tw2') + T(440, 250, 30, '🔴', 'f');
    },
    /* 7 Citations: summit flag, rising reference brackets */
    function () {
      return '<path d="M470,285 L570,110 L670,285Z" fill="#eef8fa" opacity=".9"/>' + T(570, 96, 56, '🚩', 'w') +
        T(500, 200, 26, '[1]', 'rise', ' fill="#fff" font-weight="800"') + T(570, 210, 26, '[2]', 'rise2', ' fill="#fff" font-weight="800"') + T(640, 200, 26, '[3]', 'rise3', ' fill="#fff" font-weight="800"') +
        T(420, 175, 40, '📚', 'f') + T(720, 170, 40, '📅', 'f2') + '<path d="M698,148 L742,192 M742,148 L698,192" stroke="#ef6a5b" stroke-width="6" stroke-linecap="round"/>' +
        '<text x="720" y="214" font-size="16" font-weight="800" fill="#fff" text-anchor="middle" font-family="Trebuchet MS,Segoe UI,sans-serif">2047?</text>';
    }
  ];

  function weather(mood) {
    if (mood === 'storm') {
      var d = ''; for (var i = 0; i < 34; i++) d += '<line x1="' + (i * 25) + '" y1="' + ((i * 53) % 300) + '" x2="' + (i * 25 - 10) + '" y2="' + (((i * 53) % 300) + 22) + '" stroke="#b9d4e6" stroke-width="2" opacity=".7"/>';
      return '<g class="rain">' + d + '</g><rect class="flash" width="800" height="340" fill="#fff"/><path class="flash" d="M300,40 L270,110 L300,110 L275,175" fill="none" stroke="#fff6a8" stroke-width="5"/>';
    }
    return '';
  }

  function climbers() {
    return '<g class="walk"><g transform="translate(0,310) scale(1.55) translate(0,-310)">' + G('bob', T(120, 300, 34, '🧗', '')) + G('bob', T(165, 304, 30, '🧗', ''), 'translate(0,0)') + G('bob', T(30, 308, 26, '🧗', '')) + '</g></g>';
  }

  window.Scenes = {
    svg: function (idx, mood, post) {
      mood = SKY[mood] ? mood : 'calm';
      var prop = P[Math.max(0, Math.min(7, idx))]();
      return '<svg class="scene2" viewBox="0 0 800 340" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice">' + CSS + base(mood, !!post) + prop + climbers() + weather(mood) + '</svg>';
    }
  };
})();
