set -e
R=${1:-$PWD/crazy-conflicts}
rm -rf $R && mkdir -p $R && cd $R
git init -q -b main
git config user.name "Base Dev"; git config user.email base@test.local
git config core.autocrlf false

mkdir -p src config docs assets data

# ---------- BASE ----------
cat > src/calculator.js <<'X'
// Calculator module
function add(a, b) {
  return a + b;
}

function subtract(a, b) {
  return a - b;
}

function multiply(a, b) {
  return a * b;
}

function divide(a, b) {
  return a / b;
}

module.exports = { add, subtract, multiply, divide };
X

cat > src/user-service.js <<'X'
const db = require('./db');

class UserService {
  constructor() {
    this.cache = {};
  }

  getUser(id) {
    return db.find('users', id);
  }

  createUser(data) {
    return db.insert('users', data);
  }

  deleteUser(id) {
    return db.remove('users', id);
  }

  listUsers() {
    return db.all('users');
  }
}

module.exports = UserService;
X

cat > package.json <<'X'
{
  "name": "crazy-conflicts",
  "version": "1.0.0",
  "description": "Merge conflict playground",
  "main": "src/index.js",
  "scripts": {
    "start": "node src/index.js",
    "test": "jest"
  },
  "dependencies": {
    "express": "^4.18.0",
    "lodash": "^4.17.21"
  }
}
X

cat > config/settings.yaml <<'X'
server:
  host: localhost
  port: 3000
database:
  host: db.local
  port: 5432
  name: app_db
logging:
  level: info
X

cat > README.md <<'X'
# Crazy Conflicts

This project is a playground.

## Setup
Run npm install.

## Usage
Run npm start.

## License
MIT
X

for i in $(seq 1 60); do echo "line $i: original content"; done > data/big-list.txt
printf 'alpha\nbeta\ngamma\ndelta\nepsilon\n' > data/adjacent.txt
printf 'header\nkeep me\nfooter' > data/no-newline.txt
printf 'first\nsecond\nthird\n' > data/whitespace.txt
printf 'Hello World\nPrice: 10\n' > docs/i18n.txt
cat > docs/markers.md <<'X'
# How to read conflict markers
A conflict looks like this example:
    (marker example goes here)
Done.
X
printf 'shared line\nmiddle\nend\n' > data/same-change.txt
printf 'to be modified by main, deleted by feature\nv1\n' > src/legacy-helper.js
printf 'to be deleted by main, modified by feature\nv1\n' > src/old-api.js
printf 'will be renamed differently on both sides\n' > src/utils.js
printf 'renamed on feature, deleted on main\n' > src/format.js
cat > src/routes.js <<'X'
// routes
app.get('/', home);
app.get('/about', about);
// block start
app.get('/admin', admin);
app.get('/admin/users', adminUsers);
app.get('/admin/settings', adminSettings);
// block end
app.get('/contact', contact);
X
printf 'line A\nline B\n' > data/whole-file.txt
printf '\x89PNG\r\n\x1a\nBASEIMAGE' > assets/logo.png
git add -A && git commit -qm "base: initial project"

# ---------- FEATURE branch ----------
git checkout -q -b feature
git config user.name "Feature Dev"

# 1. multi-hunk JS + non conflicting change
cat > src/calculator.js <<'X'
// Calculator module (feature: added validation)
function add(a, b) {
  validate(a, b);
  return a + b;
}

function subtract(a, b) {
  return a - b;
}

function multiply(a, b) {
  return Number((a * b).toFixed(2));
}

function divide(a, b) {
  if (b === 0) throw new Error('Cannot divide by zero');
  return a / b;
}

function validate(a, b) {
  if (typeof a !== 'number' || typeof b !== 'number') throw new TypeError('numbers only');
}

module.exports = { add, subtract, multiply, divide, validate };
X

# 2. class refactor - async
cat > src/user-service.js <<'X'
const db = require('./db');
const logger = require('./logger');

class UserService {
  constructor() {
    this.cache = new Map();
  }

  async getUser(id) {
    if (this.cache.has(id)) return this.cache.get(id);
    const user = await db.find('users', id);
    this.cache.set(id, user);
    return user;
  }

  async createUser(data) {
    logger.info('creating user');
    return db.insert('users', data);
  }

  deleteUser(id) {
    return db.remove('users', id);
  }

  listUsers() {
    return db.all('users');
  }
}

module.exports = UserService;
X

# 3. JSON
cat > package.json <<'X'
{
  "name": "crazy-conflicts",
  "version": "1.2.0",
  "description": "Merge conflict playground",
  "main": "src/index.js",
  "scripts": {
    "start": "node src/index.js",
    "test": "jest --coverage",
    "lint": "eslint ."
  },
  "dependencies": {
    "express": "^4.19.2",
    "lodash": "^4.17.21",
    "axios": "^1.6.0"
  }
}
X

# 4. YAML
cat > config/settings.yaml <<'X'
server:
  host: 0.0.0.0
  port: 8080
database:
  host: db.local
  port: 5432
  name: app_db
logging:
  level: debug
  format: json
X

# 5. README - conflicts at top and bottom, middle auto-merged
cat > README.md <<'X'
# Crazy Conflicts 🚀 (Feature Edition)

This project is a playground.

## Setup
Run npm install.

## Usage
Run npm start.

## License
Apache-2.0
X

# 6. big file - many scattered conflicts
sed -i -e 's/^line 5: original content/line 5: FEATURE edit/' \
       -e 's/^line 20: original content/line 20: FEATURE edit/' \
       -e 's/^line 21: original content/line 21: FEATURE edit/' \
       -e 's/^line 33: original content/line 33: feature only (no conflict)/' \
       -e 's/^line 45: original content/line 45: FEATURE edit/' \
       -e 's/^line 60: original content/line 60: FEATURE edit/' data/big-list.txt

# 7. adjacent lines
printf 'alpha\nBETA (feature)\ngamma\ndelta\nepsilon\n' > data/adjacent.txt
# 8. no newline at EOF
printf 'header\nkeep me (feature)\nfooter\n' > data/no-newline.txt
# 9. whitespace / line endings
printf 'first\n    second\nthird\n' > data/whitespace.txt
# 10. unicode
printf 'नमस्ते दुनिया 🌍\nPrice: ₹10\n' > docs/i18n.txt
# 11. file containing literal conflict-marker text
cat > docs/markers.md <<'X'
# How to read conflict markers
A conflict looks like this example (feature):
    <<<<<<< HEAD
    your code
    =======
    their code
    >>>>>>> branch
Done.
X
# 12. same change both sides -> no conflict
printf 'shared line CHANGED SAME\nmiddle\nend\n' > data/same-change.txt
# 13. modify/delete
git rm -q src/legacy-helper.js
# 14. delete/modify
printf 'to be deleted by main, modified by feature\nv2 - feature improved this\n' > src/old-api.js
# 15. rename/rename
git mv src/utils.js src/helpers.js
# 16. rename/delete
git mv src/format.js src/formatter.js
# 17. block edited inside (other side deletes block)
sed -i "s#app.get('/admin/users', adminUsers);#app.get('/admin/users', requireAuth, adminUsers);#" src/routes.js
# 18. whole-file emptied on feature
: > data/whole-file.txt
# 19. add/add same new file
cat > src/constants.js <<'X'
export const API_URL = 'https://api.feature.dev';
export const TIMEOUT = 5000;
export const RETRIES = 3;
X
# 20. file/directory conflict: feature adds a FILE named plugins
printf 'plugins as a file (feature)\n' > src/plugins
# 21. binary
printf '\x89PNG\r\n\x1a\nFEATUREIMAGE' > assets/logo.png
# 22. both insert at same spot
sed -i "s#app.get('/contact', contact);#app.get('/contact', contact);\napp.get('/blog', blog);\napp.get('/blog/:id', blogPost);#" src/routes.js
# 23. feature-only new file (no conflict)
printf 'only on feature\n' > docs/CHANGELOG.md
# 24. executable bit
chmod +x src/calculator.js

git add -A && git commit -qm "feature: validation, async users, new deps, renames"

# ---------- MAIN branch ----------
git checkout -q main
git config user.name "Main Dev"

cat > src/calculator.js <<'X'
// Calculator module (main: added logging)
const log = require('./log');

function add(a, b) {
  log('add');
  return a + b;
}

function subtract(a, b) {
  return a - b;
}

function multiply(a, b) {
  return Math.round(a * b);
}

function divide(a, b) {
  if (!b) return NaN;
  return a / b;
}

function power(a, b) {
  return a ** b;
}

module.exports = { add, subtract, multiply, divide, power };
X

cat > src/user-service.js <<'X'
const db = require('./db');

class UserService {
  constructor(options = {}) {
    this.cache = {};
    this.ttl = options.ttl || 60;
  }

  getUser(id) {
    const cached = this.cache[id];
    if (cached && cached.expires > Date.now()) return cached.value;
    return db.find('users', id);
  }

  createUser(data) {
    if (!data.email) throw new Error('email required');
    return db.insert('users', data);
  }

  listUsers() {
    return db.all('users');
  }
}

module.exports = UserService;
X

cat > package.json <<'X'
{
  "name": "crazy-conflicts",
  "version": "1.1.5",
  "description": "Merge conflict playground",
  "main": "src/index.js",
  "scripts": {
    "start": "node src/index.js",
    "test": "vitest",
    "build": "tsc"
  },
  "dependencies": {
    "express": "^5.0.0",
    "lodash": "^4.17.21",
    "zod": "^3.22.0"
  }
}
X

cat > config/settings.yaml <<'X'
server:
  host: localhost
  port: 3000
  timeout: 30
database:
  host: prod-db.internal
  port: 5432
  name: app_db
logging:
  level: warn
X

cat > README.md <<'X'
# Crazy Conflicts (Main Edition)

This project is a playground for testing merges.

## Setup
Run npm install.

## Usage
Run npm start.

## License
GPL-3.0
X

sed -i -e 's/^line 5: original content/line 5: MAIN edit/' \
       -e 's/^line 20: original content/line 20: MAIN edit/' \
       -e 's/^line 21: original content/line 21: MAIN edit/' \
       -e 's/^line 10: original content/line 10: main only (no conflict)/' \
       -e 's/^line 45: original content/line 45: MAIN edit/' \
       -e 's/^line 60: original content/line 60: MAIN edit/' data/big-list.txt

printf 'alpha\nbeta\nGAMMA (main)\ndelta\nepsilon\n' > data/adjacent.txt
printf 'header\nkeep me (main)\nfooter' > data/no-newline.txt
printf 'first\r\nsecond\r\nthird\r\n' > data/whitespace.txt
printf 'Hola Mundo 👋\nPrice: $10\n' > docs/i18n.txt
cat > docs/markers.md <<'X'
# How to read conflict markers
A conflict looks like this example (main):
    <<<<<<< ours
    =======
    >>>>>>> theirs
Done.
X
printf 'shared line CHANGED SAME\nmiddle\nend\n' > data/same-change.txt
printf 'to be modified by main, deleted by feature\nv2 - main still needs this\n' > src/legacy-helper.js
git rm -q src/old-api.js
git mv src/utils.js src/common.js
git rm -q src/format.js
# delete the admin block
sed -i "/\/\/ block start/,/\/\/ block end/d" src/routes.js
sed -i "s#app.get('/contact', contact);#app.get('/contact', contact);\napp.get('/shop', shop);\napp.get('/cart', cart);#" src/routes.js
printf 'line A\nline B\nline C added by main\n' > data/whole-file.txt
cat > src/constants.js <<'X'
export const API_URL = 'https://api.main.prod';
export const TIMEOUT = 10000;
export const DEBUG = false;
X
mkdir -p src/plugins && printf 'plugins as a directory (main)\n' > src/plugins/index.js
printf '\x89PNG\r\n\x1a\nMAINIMAGE' > assets/logo.png
printf 'only on main\n' > docs/CONTRIBUTING.md

git add -A && git commit -qm "main: logging, ttl cache, new deps, cleanup"

# ---------- MERGE ----------
git merge feature -m "merge feature" || true
