// domutils 3 has no fix for its 2026-12-22 advisories, and cheerio 1.2 does not run on domutils 4
// because isTag is gone. Everything here is the official 4.1.2 except that one helper.
// Remove this package and its override once a cheerio release depends on domutils 4.1 or later.
module.exports = {
  ...require('domutils-upstream'),
  isTag: require('domhandler').isTag,
};
