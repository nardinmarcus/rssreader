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

// Toolbar glyphs from MingCute Icon (https://github.com/Richard9394/MingCute, Apache-2.0),
// the set Folo uses: one 24px grid and one weight, so the reader top bar and sidebar toggle read as a single family.
const TOOL_ICONS = {
  "tool-unread": [
    [
      "path",
      {
        "d": "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M2 12C2 6.477 6.477 2 12 2s10 4.477 10 10-4.477 10-10 10S2 17.523 2 12",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-star": [
    [
      "path",
      {
        "d": "M10.92 2.868a1.25 1.25 0 0 1 2.16 0l2.795 4.798 5.428 1.176a1.25 1.25 0 0 1 .667 2.054l-3.7 4.141.56 5.525a1.25 1.25 0 0 1-1.748 1.27L12 19.592l-5.082 2.24a1.25 1.25 0 0 1-1.748-1.27l.56-5.525-3.7-4.14a1.25 1.25 0 0 1 .667-2.055l5.428-1.176zM12 4.987 9.687 8.959a1.25 1.25 0 0 1-.816.592l-4.492.973 3.062 3.427c.234.262.347.61.312.959l-.463 4.573 4.206-1.854a1.25 1.25 0 0 1 1.008 0l4.206 1.854-.463-4.573a1.25 1.25 0 0 1 .311-.959l3.063-3.427-4.492-.973a1.25 1.25 0 0 1-.816-.592z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-star-fill": [
    [
      "path",
      {
        "d": "M10.92 2.868a1.25 1.25 0 0 1 2.16 0l2.795 4.798 5.428 1.176a1.25 1.25 0 0 1 .667 2.054l-3.7 4.141.56 5.525a1.25 1.25 0 0 1-1.748 1.27L12 19.592l-5.082 2.24a1.25 1.25 0 0 1-1.748-1.27l.56-5.525-3.7-4.14a1.25 1.25 0 0 1 .667-2.055l5.428-1.176z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-like": [
    [
      "path",
      {
        "d": "M9.821 3.212c.296-.69 1.06-1.316 2.024-1.13 1.474.283 3.039 1.401 3.149 3.214L15 5.5V8h2.405a4 4 0 0 1 3.966 4.522l-.03.194-.91 5a4 4 0 0 1-3.736 3.28l-.199.004H6a3 3 0 0 1-2.995-2.824L3 18v-6a3 3 0 0 1 2.824-2.995L6 9h1.34zM7 11H6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h1zm4.625-6.92-2.544 5.937a1 1 0 0 0-.072.259L9 10.41V19h7.496a2 2 0 0 0 1.933-1.486l.035-.156.91-5a2 2 0 0 0-1.82-2.353L17.405 10H15a2 2 0 0 1-1.995-1.85L13 8V5.5c0-.553-.434-1.116-1.205-1.37z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-like-fill": [
    [
      "path",
      {
        "d": "M15 8h2.405a4 4 0 0 1 3.936 4.716l-.91 5A4 4 0 0 1 16.497 21H8V9l1.821-5.788c.296-.69 1.06-1.316 2.024-1.13C13.374 2.375 15 3.566 15 5.5zM6 9a3 3 0 0 0-3 3v6a3 3 0 0 0 3 3z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-copy": [
    [
      "path",
      {
        "d": "M9 2a2 2 0 0 0-2 2v2h2V4h11v11h-2v2h2a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zM4 7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zm0 2h11v11H4z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-share": [
    [
      "path",
      {
        "d": "M10.114 4.491c.076-.795.906-1.45 1.743-.972 1.74 1.019 3.382 2.18 4.97 3.421 1.96 1.548 3.533 3.007 4.647 4.172.483.507.438 1.308-.024 1.792a42.072 42.072 0 0 1-3.495 3.228c-1.938 1.587-3.945 3.125-6.13 4.358-.741.418-1.544-.06-1.687-.801l-.017-.113-.227-3.574c-1.816.038-3.574.662-4.98 1.823l-.265.222-.128.104-.247.192c-.04.03-.08.06-.12.088l-.23.16a4.72 4.72 0 0 1-.218.135l-.206.111C2.534 19.314 2 18.892 2 17c0-4.404 3.245-8.323 7.632-8.917l.259-.031zm1.909 1.474-.192 3.472a.5.5 0 0 1-.447.47l-1.361.142c-3.065.366-5.497 2.762-5.948 5.894a9.952 9.952 0 0 1 5.135-1.912l.397-.023 1.704-.036a.5.5 0 0 1 .51.472l.197 3.596c1.603-1.021 3.131-2.196 4.664-3.45a43.717 43.717 0 0 0 2.857-2.595l-.258-.256-.556-.533a48.15 48.15 0 0 0-3.134-2.693 46.172 46.172 0 0 0-3.568-2.548",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-open": [
    [
      "path",
      {
        "d": "M11 6a1 1 0 1 1 0 2H5v11h11v-6a1 1 0 1 1 2 0v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zm9-3a1 1 0 0 1 1 1v5a1 1 0 1 1-2 0V6.414l-8.293 8.293a1 1 0 0 1-1.414-1.414L17.586 5H15a1 1 0 1 1 0-2Z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-prefs": [
    [
      "path",
      {
        "d": "M16 15c1.306 0 2.418.835 2.83 2H20a1 1 0 1 1 0 2h-1.17a3.001 3.001 0 0 1-5.66 0H4a1 1 0 1 1 0-2h9.17A3.001 3.001 0 0 1 16 15m0 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2M8 9a3 3 0 0 1 2.762 1.828l.067.172H20a1 1 0 0 1 .117 1.993L20 13h-9.17a3.001 3.001 0 0 1-5.592.172L5.17 13H4a1 1 0 0 1-.117-1.993L4 11h1.17A3.001 3.001 0 0 1 8 9m0 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2m8-8c1.306 0 2.418.835 2.83 2H20a1 1 0 1 1 0 2h-1.17a3.001 3.001 0 0 1-5.66 0H4a1 1 0 0 1 0-2h9.17A3.001 3.001 0 0 1 16 3m0 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-delete": [
    [
      "path",
      {
        "d": "M14.28 2a2 2 0 0 1 1.897 1.368L16.72 5H20a1 1 0 1 1 0 2l-.003.071-.867 12.143A3 3 0 0 1 16.138 22H7.862a3 3 0 0 1-2.992-2.786L4.003 7.07A1.01 1.01 0 0 1 4 7a1 1 0 0 1 0-2h3.28l.543-1.632A2 2 0 0 1 9.721 2zm3.717 5H6.003l.862 12.071a1 1 0 0 0 .997.929h8.276a1 1 0 0 0 .997-.929zM10 10a1 1 0 0 1 .993.883L11 11v5a1 1 0 0 1-1.993.117L9 16v-5a1 1 0 0 1 1-1m4 0a1 1 0 0 1 1 1v5a1 1 0 1 1-2 0v-5a1 1 0 0 1 1-1m.28-6H9.72l-.333 1h5.226z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-more": [
    [
      "path",
      {
        "d": "M6 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3m6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3m6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-panel-left": [
    [
      "path",
      {
        "d": "M5 3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm5 2h9v14h-9zM8 5H5v14h3z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-panel-right": [
    [
      "path",
      {
        "d": "M5 3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm11 2h3v14h-3zm-2 0H5v14h9z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-back": [
    [
      "path",
      {
        "d": "M3.636 11.293a1 1 0 0 0 0 1.414l5.657 5.657a1 1 0 0 0 1.414-1.414L6.757 13H20a1 1 0 1 0 0-2H6.757l3.95-3.95a1 1 0 0 0-1.414-1.414l-5.657 5.657Z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-original": [
    [
      "path",
      {
        "d": "M4 4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm14 0H6v16h12zM8 9a1 1 0 0 1 1-1h6a1 1 0 1 1 0 2H9a1 1 0 0 1-1-1m1 4a1 1 0 1 0 0 2h3a1 1 0 1 0 0-2z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-translate": [
    [
      "path",
      {
        "d": "M9 3a1 1 0 0 1 .993.883L10 4v1h4a1 1 0 0 1 .116 1.993L14 7h-1.055c-.223 2.032-1.116 3.99-2.545 5.688.523.454 1.102.878 1.735 1.266l.386.228 2.067-4.592a1 1 0 0 1 1.763-.115l.06.115 4.5 10a1 1 0 0 1-1.77.924l-.053-.104L18.003 18h-5.007l-1.084 2.41a1 1 0 0 1-1.866-.711l.042-.11 1.61-3.576a15.229 15.229 0 0 1-2.7-1.894c-1.287 1.136-2.848 2.098-4.627 2.81a1 1 0 1 1-.743-1.857c1.557-.623 2.887-1.441 3.972-2.382a11.466 11.466 0 0 1-1.978-3.34 1 1 0 0 1 1.873-.702A9.41 9.41 0 0 0 9 11.244c.989-1.227 1.625-2.576 1.877-3.931L10.928 7H4a1 1 0 0 1-.117-1.993L4 5h4V4a1 1 0 0 1 1-1m8.103 13L15.5 12.437 13.898 16z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-onepage": [
    [
      "path",
      {
        "d": "M11.121 20.615a7.935 7.935 0 0 0-.853-.457c-.733-.339-1.711-.658-2.768-.658-1.279 0-2.438.468-3.18.862a1.592 1.592 0 0 1-1.514-.02A1.534 1.534 0 0 1 2 19V6.5c0-.621.295-1.263.898-1.629C3.672 4.401 5.414 3.5 7.5 3.5c1.581 0 3.145.51 4.5 1.31 1.355-.8 2.919-1.31 4.5-1.31 2.086 0 3.828.9 4.602 1.371.603.366.898 1.008.898 1.629V19c0 .633-.379 1.106-.806 1.342a1.592 1.592 0 0 1-1.515.02c-.741-.394-1.9-.862-3.179-.862-1.057 0-2.035.32-2.768.658a7.935 7.935 0 0 0-.853.457c-.284.177-.524.385-.878.385-.356 0-.595-.208-.88-.385M4 18.294V6.542c.673-.4 2-1.042 3.5-1.042 1.23 0 2.448.418 3.5 1.042v11.752c-.885-.396-2.113-.794-3.5-.794-1.381 0-2.609.395-3.5.794m9 0c.885-.396 2.113-.794 3.5-.794 1.381 0 2.609.395 3.5.794V6.542c-.673-.4-2-1.042-3.5-1.042-1.23 0-2.448.418-3.5 1.042z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-draft": [
    [
      "path",
      {
        "d": "M19 19a1 1 0 0 1 .117 1.993L19 21h-7a1 1 0 0 1-.117-1.993L12 19zM16.096 4.368a2.5 2.5 0 0 1 3.657 3.405l-.122.13L8.735 18.8a1.5 1.5 0 0 1-.32.244l-.12.06-3.804 1.73c-.808.367-1.638-.417-1.365-1.225l.04-.1 1.73-3.805a1.5 1.5 0 0 1 .213-.34l.09-.1L16.097 4.368Zm2.121 1.414a.5.5 0 0 0-.638-.057l-.069.057L6.678 16.614l-.589 1.297 1.296-.59L18.217 6.49a.5.5 0 0 0 0-.708",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-sidebar-open": [
    [
      "path",
      {
        "d": "M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 5H5v14h3zm11 0h-9v14h9zm-4.793 4.172 2.121 2.12a1 1 0 0 1 0 1.415l-2.12 2.121a1 1 0 1 1-1.415-1.414L14.207 12l-1.414-1.414a1 1 0 0 1 1.414-1.414",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
      }
    ]
  ],
  "tool-sidebar-close": [
    [
      "path",
      {
        "d": "M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 5H5v14h3zm11 0h-9v14h9zm-4.207 4.172a1 1 0 0 1 1.497 1.32l-.083.094L14.793 12l1.414 1.414a1 1 0 0 1-1.32 1.498l-.094-.084-2.121-2.12a1 1 0 0 1-.084-1.32l.084-.095z",
        "fill": "currentColor",
        "stroke": "none",
        "fill-rule": "evenodd",
        "clip-rule": "evenodd"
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
for (const [key, nodes] of Object.entries({ ...NAMOO_ICONS, ...TOOL_ICONS })) {
  if (iconNodes[key]) throw new Error(`Namoo icon collides with a Lucide icon: ${key}`);
  iconNodes[key] = nodes;
}

const output = `// Generated by scripts/generate-lucide-icons.js from lucide ${lucidePackage.version}, plus Namoo view-* glyphs
// and MingCute tool-* glyphs. Lucide icons are ISC licensed (node_modules/lucide/LICENSE);
// MingCute icons are Apache-2.0 (https://github.com/Richard9394/MingCute).
window.QM_LUCIDE_ICONS = ${JSON.stringify(iconNodes)};
`;

const outputPath = path.join(__dirname, '..', 'public', 'lucide-icons.js');
fs.writeFileSync(outputPath, output);
console.log(`Wrote ${Object.keys(iconNodes).length} Lucide icons to ${path.relative(process.cwd(), outputPath)}`);
