#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { icons } = require('lucide');
const lucidePackage = require('lucide/package.json');

const ICONS = [
  ['a-arrow-down', 'AArrowDown'],
  ['a-arrow-up', 'AArrowUp'],
  ['archive', 'Archive'],
  ['arrow-left', 'ArrowLeft'],
  ['arrow-right', 'ArrowRight'],
  ['book-open-text', 'BookOpenText'],
  ['bot', 'Bot'],
  ['boxes', 'Boxes'],
  ['check', 'Check'],
  ['check-check', 'CheckCheck'],
  ['circle-alert', 'CircleAlert'],
  ['circle-dot', 'CircleDot'],
  ['circle-help', 'CircleHelp'],
  ['copy', 'Copy'],
  ['corner-down-left', 'CornerDownLeft'],
  ['download', 'Download'],
  ['ellipsis', 'Ellipsis'],
  ['ellipsis-vertical', 'EllipsisVertical'],
  ['external-link', 'ExternalLink'],
  ['file-search', 'FileSearch'],
  ['file-text', 'FileText'],
  ['flame', 'Flame'],
  ['forward', 'Forward'],
  ['hash', 'Hash'],
  ['highlighter', 'Highlighter'],
  ['history', 'History'],
  ['languages', 'Languages'],
  ['layout-dashboard', 'LayoutDashboard'],
  ['link', 'Link'],
  ['loader-circle', 'LoaderCircle'],
  ['log-in', 'LogIn'],
  ['maximize-2', 'Maximize2'],
  ['message-circle-plus', 'MessageCirclePlus'],
  ['message-square-text', 'MessageSquareText'],
  ['minimize-2', 'Minimize2'],
  ['monitor', 'Monitor'],
  ['more-horizontal', 'MoreHorizontal'],
  ['moon', 'Moon'],
  ['newspaper', 'Newspaper'],
  ['panel-left-close', 'PanelLeftClose'],
  ['panel-left-open', 'PanelLeftOpen'],
  ['panel-right-close', 'PanelRightClose'],
  ['panel-right-open', 'PanelRightOpen'],
  ['panel-left', 'PanelLeft'],
  ['panel-right', 'PanelRight'],
  ['pencil', 'Pencil'],
  ['plus', 'Plus'],
  ['podcast', 'Podcast'],
  ['quote', 'Quote'],
  ['refresh-cw', 'RefreshCw'],
  ['rss', 'Rss'],
  ['search', 'Search'],
  ['send', 'Send'],
  ['settings', 'Settings'],
  ['sliders-horizontal', 'SlidersHorizontal'],
  ['sparkles', 'Sparkles'],
  ['star', 'Star'],
  ['sun', 'Sun'],
  ['sun-moon', 'SunMoon'],
  ['thumbs-down', 'ThumbsDown'],
  ['thumbs-up', 'ThumbsUp'],
  ['trash-2', 'Trash2'],
  ['user', 'User'],
  ['users', 'Users'],
  ['x', 'X'],
];

// Namoo-drawn filled glyphs for the sidebar view bar (Folo-style tiles). Not part of Lucide;
// kept here so regenerating the Lucide subset does not drop them.
const NAMOO_ICONS = {
  "view-all": [
    [
      "path",
      {
        "d": "M5.6 3h2.8a2.6 2.6 0 0 1 2.6 2.6v2.8a2.6 2.6 0 0 1 -2.6 2.6h-2.8a2.6 2.6 0 0 1 -2.6 -2.6v-2.8a2.6 2.6 0 0 1 2.6 -2.6z",
        "fill": "currentColor",
        "stroke": "none"
      }
    ],
    [
      "path",
      {
        "d": "M5.6 13h2.8a2.6 2.6 0 0 1 2.6 2.6v2.8a2.6 2.6 0 0 1 -2.6 2.6h-2.8a2.6 2.6 0 0 1 -2.6 -2.6v-2.8a2.6 2.6 0 0 1 2.6 -2.6z",
        "fill": "currentColor",
        "stroke": "none"
      }
    ],
    [
      "path",
      {
        "d": "M15.6 13h2.8a2.6 2.6 0 0 1 2.6 2.6v2.8a2.6 2.6 0 0 1 -2.6 2.6h-2.8a2.6 2.6 0 0 1 -2.6 -2.6v-2.8a2.6 2.6 0 0 1 2.6 -2.6z",
        "fill": "currentColor",
        "stroke": "none"
      }
    ],
    [
      "circle",
      {
        "cx": "17",
        "cy": "7",
        "r": "4",
        "fill": "currentColor",
        "stroke": "none"
      }
    ]
  ],
  "view-article": [
    [
      "path",
      {
        "d": "M7.4 2h9.2a3.4 3.4 0 0 1 3.4 3.4v13.2a3.4 3.4 0 0 1 -3.4 3.4h-9.2a3.4 3.4 0 0 1 -3.4 -3.4v-13.2a3.4 3.4 0 0 1 3.4 -3.4zM8 6.5h5v2H8zM8 11h8v2H8zM8 15.5h8v2H8z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "view-news": [
    [
      "path",
      {
        "d": "M9.5 3h9a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-9a3 3 0 0 1 -3 -3v-12a3 3 0 0 1 3 -3zM9.5 6.5h9v4.5h-9zM9.5 13.2h9v1.8h-9zM9.5 16.6h6v1.8h-6z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ],
    [
      "path",
      {
        "d": "M4.0 8.5h0.0a1.5 1.5 0 0 1 1.5 1.5v9.5a1.5 1.5 0 0 1 -1.5 1.5h-0.0a1.5 1.5 0 0 1 -1.5 -1.5v-9.5a1.5 1.5 0 0 1 1.5 -1.5z",
        "fill": "currentColor",
        "stroke": "none"
      }
    ]
  ],
  "view-periodicals": [
    [
      "path",
      {
        "d": "M4.6 4h1.3999999999999995a1.6 1.6 0 0 1 1.6 1.6v13.3a1.6 1.6 0 0 1 -1.6 1.6h-1.3999999999999995a1.6 1.6 0 0 1 -1.6 -1.6v-13.3a1.6 1.6 0 0 1 1.6 -1.6zM4.2 7.2h2.2v1.4H4.2z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ],
    [
      "path",
      {
        "d": "M10.6 2.5h1.3999999999999995a1.6 1.6 0 0 1 1.6 1.6v14.8a1.6 1.6 0 0 1 -1.6 1.6h-1.3999999999999995a1.6 1.6 0 0 1 -1.6 -1.6v-14.8a1.6 1.6 0 0 1 1.6 -1.6zM10.2 5.7h2.2v1.4h-2.2z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ],
    [
      "rect",
      {
        "x": "15.4",
        "y": "4.6",
        "width": "4.6",
        "height": "16.4",
        "rx": "1.6",
        "transform": "rotate(-15 17.7 12.8)",
        "fill": "currentColor",
        "stroke": "none"
      }
    ]
  ],
  "view-podcast": [
    [
      "path",
      {
        "d": "M12.0 2h0.0a3.5 3.5 0 0 1 3.5 3.5v5.0a3.5 3.5 0 0 1 -3.5 3.5h-0.0a3.5 3.5 0 0 1 -3.5 -3.5v-5.0a3.5 3.5 0 0 1 3.5 -3.5z",
        "fill": "currentColor",
        "stroke": "none"
      }
    ],
    [
      "path",
      {
        "d": "M5.5 11a6.5 6.5 0 0 0 13 0",
        "fill": "none",
        "stroke-width": "2.2"
      }
    ],
    [
      "path",
      {
        "d": "M12 17.5V21",
        "fill": "none",
        "stroke-width": "2.2"
      }
    ],
    [
      "path",
      {
        "d": "M8.5 21.2h7",
        "fill": "none",
        "stroke-width": "2.2"
      }
    ]
  ],
  "view-starred": [
    [
      "path",
      {
        "d": "M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z",
        "fill": "currentColor",
        "stroke-width": "1.6"
      }
    ]
  ]
};

const iconNodes = {};
for (const [key, exportName] of ICONS) {
  if (!icons[exportName]) {
    throw new Error(`Lucide icon export not found: ${exportName}`);
  }
  iconNodes[key] = icons[exportName];
}
for (const [key, nodes] of Object.entries(NAMOO_ICONS)) {
  if (iconNodes[key]) throw new Error(`Namoo icon collides with a Lucide icon: ${key}`);
  iconNodes[key] = nodes;
}

const output = `// Generated by scripts/generate-lucide-icons.js from lucide ${lucidePackage.version}, plus Namoo view-* glyphs.
// Lucide icons are ISC licensed. See node_modules/lucide/LICENSE.
window.QM_LUCIDE_ICONS = ${JSON.stringify(iconNodes)};
`;

const outputPath = path.join(__dirname, '..', 'public', 'lucide-icons.js');
fs.writeFileSync(outputPath, output);
console.log(`Wrote ${Object.keys(iconNodes).length} Lucide icons to ${path.relative(process.cwd(), outputPath)}`);
