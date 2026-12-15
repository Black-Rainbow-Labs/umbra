// The `search` group: a generated Python repository of 600 to 1,500 files where one business rule
// is written several different ways in 3 to 6 places. The task is to find every place by reading
// and change it to use one constant, without touching look alike code (decoys).

import { fillerModule, modulePaths, packageFiles } from "../text.mjs";

const VARIANTS = {
  lb_kg: {
    constFile: "app/core/units.py", constName: "LB_TO_KG", constLine: "# Pounds to kilograms, exact.\nLB_TO_KG = 0.45359237\n",
    names: ["parcel_weight_kg", "to_metric_weight", "freight_kg", "pallet_mass_kg", "customs_weight_kg", "label_weight_kg"],
    args: ["weight_lb", "pounds", "lbs", "w_lb", "weight_pounds", "lb"],
    forms: [
      { old: "return {a} * 0.4536" }, { old: "return {a} / 2.2046" }, { old: "grams = {a} * 453.6\n    return grams / 1000" }, { old: "return {a} * 0.454" },
      { old: "kilos = {a} / 2.2\n    return round(kilos, 3)", fixed: "return round({a} * LB_TO_KG, 3)", checks: ["f(10) == 4.536", "f(1) == 0.454"] },
      { old: "ounces = {a} * 16\n    return ounces * 0.02835" },
    ],
    fixed: "return {a} * LB_TO_KG", checks: ["abs(f(10) - 4.5359237) < 1e-9", "abs(f(3.5) - 3.5 * 0.45359237) < 1e-9"],
    decoys: [
      { name: "kg_to_lb", body: "def kg_to_lb(kg):\n    return kg * 2.2046\n", check: "abs(f(10) - 22.046) < 1e-9" },
      { name: "ounces_to_grams", body: "def ounces_to_grams(oz):\n    return oz * 28.35\n", check: "abs(f(2) - 56.7) < 1e-9" },
      { name: "miles_to_km_estimate", body: "def miles_to_km_estimate(miles):\n    return miles * 1.6\n", check: "abs(f(10) - 16.0) < 1e-9" },
      { name: "loyalty_multiplier", body: "def loyalty_multiplier(level):\n    return 1 + level * 0.454\n", check: "abs(f(2) - 1.908) < 1e-9" },
    ],
    prompt: "Package weights are entered in pounds, and several functions in this repository convert them to kilograms, each with its own rounded factor. Customs now rejects the rounded values. Change every function that converts pounds to kilograms so it uses `LB_TO_KG` from `app/core/units.py` (0.45359237) and returns the exact result. A function that rounds its result keeps the same rounding. Functions that convert other units, or convert kilograms to pounds, must not change.",
  },
  mi_km: {
    constFile: "app/core/units.py", constName: "MI_TO_KM", constLine: "# Miles to kilometers, exact.\nMI_TO_KM = 1.609344\n",
    names: ["trip_distance_km", "route_length_km", "to_kilometers", "leg_km", "odometer_km", "mileage_in_km"],
    args: ["miles", "mi", "distance_mi", "dist_miles", "trip_miles", "m"],
    forms: [
      { old: "return {a} * 1.6" }, { old: "return {a} * 1.609" }, { old: "return {a} / 0.621" }, { old: "meters = {a} * 1609\n    return meters / 1000" },
      { old: "return round({a} * 1.61, 2)", fixed: "return round({a} * MI_TO_KM, 2)", checks: ["f(10) == 16.09", "f(100) == 160.93"] },
      { old: "feet = {a} * 5280\n    return feet * 0.0003" },
    ],
    fixed: "return {a} * MI_TO_KM", checks: ["abs(f(10) - 16.09344) < 1e-9", "abs(f(2.5) - 2.5 * 1.609344) < 1e-9"],
    decoys: [
      { name: "km_to_miles", body: "def km_to_miles(km):\n    return km * 0.621371\n", check: "abs(f(10) - 6.21371) < 1e-9" },
      { name: "feet_to_meters", body: "def feet_to_meters(feet):\n    return feet * 0.3048\n", check: "abs(f(10) - 3.048) < 1e-9" },
      { name: "price_markup", body: "def price_markup(price):\n    return price * 1.6\n", check: "abs(f(10) - 16.0) < 1e-9" },
      { name: "speed_bonus", body: "def speed_bonus(rank):\n    return rank * 1.609\n", check: "abs(f(2) - 3.218) < 1e-9" },
    ],
    prompt: "Distances are entered in miles, and several functions in this repository convert them to kilometers, each with its own rounded factor. The new route planner needs exact values. Change every function that converts miles to kilometers so it uses `MI_TO_KM` from `app/core/units.py` (1.609344) and returns the exact result. A function that rounds its result keeps the same rounding. Functions that convert other units, or convert kilometers to miles, must not change.",
  },
  tax: {
    constFile: "app/core/tax.py", constName: "TAX_RATE", constLine: "# Sales tax rate.\nTAX_RATE = 0.0775\n",
    names: ["sales_tax", "tax_for_order", "invoice_tax", "cart_tax_amount", "receipt_tax", "checkout_tax"],
    args: ["subtotal", "amount", "net", "cart_total", "base", "order_subtotal"],
    forms: [
      { old: "return {a} * 0.0725" }, { old: "return {a} * 7.25 / 100" }, { old: "return {a} * 725 / 10000" }, { old: "return {a} * 1.0725 - {a}" },
      { old: "return round({a} * 0.0725, 2)", fixed: "return round({a} * TAX_RATE, 2)", checks: ["f(100) == 7.75", "f(19.99) == 1.55"] },
      { old: "rate_percent = 7.25\n    return {a} * rate_percent / 100" },
    ],
    fixed: "return {a} * TAX_RATE", checks: ["abs(f(100) - 7.75) < 1e-9", "abs(f(40) - 3.1) < 1e-9"],
    decoys: [
      { name: "late_fee", body: "def late_fee(balance):\n    return balance * 0.0725\n", check: "abs(f(100) - 7.25) < 1e-9" },
      { name: "insurance_premium", body: "def insurance_premium(value):\n    return value * 7.25 / 100\n", check: "abs(f(100) - 7.25) < 1e-9" },
      { name: "card_surcharge", body: "def card_surcharge(amount):\n    return amount * 0.0275\n", check: "abs(f(100) - 2.75) < 1e-9" },
      { name: "restocking_fee", body: "def restocking_fee(price):\n    return round(price * 0.0725, 2)\n", check: "f(100) == 7.25" },
    ],
    prompt: "The sales tax rate went from 7.25% to 7.75%. The rate is now `TAX_RATE` in `app/core/tax.py`. Several functions in this repository compute sales tax with the old rate, each written its own way. Change every function that computes sales tax so it uses `TAX_RATE`. A function that rounds its result keeps the same rounding. Other charges that happen to use 7.25%, such as fees and premiums, must not change.",
  },
  session: {
    constFile: "app/core/session.py", constName: "SESSION_TIMEOUT_S", constLine: "# How long a signed in session lasts, in seconds.\nSESSION_TIMEOUT_S = 2700\n",
    names: ["session_expires_at", "idle_logout_at", "login_valid_until", "token_expiry", "auth_deadline", "sign_out_due"],
    args: ["now", "started", "last_seen", "issued_at", "t", "login_time"],
    forms: [
      { old: "return {a} + 1800" }, { old: "return {a} + 30 * 60" }, { old: "return {a} + 0.5 * 3600" },
      { old: "return {a} + datetime.timedelta(minutes=30)", fixed: "return {a} + datetime.timedelta(seconds=SESSION_TIMEOUT_S)", imports: "import datetime\n", checks: ["f(datetime.datetime(2026, 1, 1, 12, 0)) == datetime.datetime(2026, 1, 1, 12, 45)"] },
      { arg: "now_ms", old: "return {a} + 1800000", fixed: "return {a} + SESSION_TIMEOUT_S * 1000", ms: true, checks: ["f(1000) == 2701000"] },
      { old: "limit = 30\n    return {a} + limit * 60" },
    ],
    fixed: "return {a} + SESSION_TIMEOUT_S", checks: ["f(1000) == 3700", "f(0) == 2700"],
    decoys: [
      { name: "cache_expires_at", body: "def cache_expires_at(now):\n    return now + 1800\n", check: "f(1000) == 2800" },
      { name: "report_window_end", body: "def report_window_end(start):\n    return start + 30 * 60\n", check: "f(1000) == 2800" },
      { name: "upload_limit_kb", body: "def upload_limit_kb():\n    return 1800\n", check: "f() == 1800" },
      { name: "draft_autosave_at", body: "def draft_autosave_at(now):\n    return now + 0.5 * 3600\n", check: "f(0) == 1800" },
    ],
    prompt: "A signed in session now lasts 45 minutes instead of 30. The new length is `SESSION_TIMEOUT_S` in `app/core/session.py`, in seconds. Several functions in this repository compute when a session or a login ends, each with 30 minutes written its own way. Change each of them to use `SESSION_TIMEOUT_S`, keeping each function's own units and return type. Other durations of 30 minutes, such as cache lifetimes, report windows and autosaves, must not change.",
  },
  shipping: {
    constFile: "app/core/shipping.py", constName: "FREE_SHIPPING_MIN", constLine: "# Orders at or above this subtotal ship free.\nFREE_SHIPPING_MIN = 75.00\n",
    names: ["ships_free", "qualifies_for_free_shipping", "free_delivery", "waive_shipping", "shipping_is_free", "no_delivery_charge"],
    args: ["subtotal", "amount", "order_total", "basket", "total", "value"],
    forms: [
      { old: "return {a} >= 50" }, { old: "return {a} > 49.99" }, { old: "return not {a} < 50" },
      { name: "shipping_fee", old: "if {a} >= 50:\n        return 0.0\n    return 6.95", fixed: "if {a} >= FREE_SHIPPING_MIN:\n        return 0.0\n    return 6.95", checks: ["f(74.99) == 6.95", "f(75) == 0.0", "f(50) == 6.95"] },
      { arg: "subtotal_cents", old: "return {a} >= 5000", fixed: "return {a} >= FREE_SHIPPING_MIN * 100", cents: true, checks: ["f(7499) is False", "f(7500) is True", "f(5000) is False"] },
      { old: "threshold = 50\n    return {a} >= threshold" },
    ],
    fixed: "return {a} >= FREE_SHIPPING_MIN", checks: ["f(49.99) is False", "f(74.99) is False", "f(75) is True", "f(120) is True"],
    decoys: [
      { name: "bulk_discount_applies", body: "def bulk_discount_applies(quantity):\n    return quantity >= 50\n", check: "f(50) is True" },
      { name: "loyalty_bonus_due", body: "def loyalty_bonus_due(points):\n    return points >= 5000\n", check: "f(5000) is True" },
      { name: "needs_fraud_review", body: "def needs_fraud_review(amount):\n    return amount > 49.99\n", check: "f(50) is True" },
      { name: "small_parcel", body: "def small_parcel(weight):\n    return not weight < 50\n", check: "f(50) is True" },
    ],
    prompt: "Orders now ship free from a subtotal of 75.00 instead of 50.00. The new limit is `FREE_SHIPPING_MIN` in `app/core/shipping.py`. Several functions in this repository decide free shipping or the shipping fee with the old limit, each written its own way. Change each of them to use `FREE_SHIPPING_MIN`, keeping each function's own units (some work in cents) and return type. Other limits that happen to be 50, such as quantity discounts, loyalty points and fraud review, must not change.",
  },
  retry: {
    constFile: "app/core/retry.py", constName: "MAX_ATTEMPTS", constLine: "# How many times a call to an outside service is tried in total.\nMAX_ATTEMPTS = 5\n",
    names: ["fetch_with_retry", "send_with_retries", "upload_retrying", "call_payment_api", "sync_remote", "push_webhook"],
    args: ["op", "call", "request", "action", "fn", "job"],
    forms: [
      { old: "for attempt in range(3):\n        try:\n            return {a}()\n        except Exception:\n            if attempt == 2:\n                raise", fixed: "for attempt in range(MAX_ATTEMPTS):\n        try:\n            return {a}()\n        except Exception:\n            if attempt == MAX_ATTEMPTS - 1:\n                raise" },
      { old: "tries = 0\n    while True:\n        tries += 1\n        try:\n            return {a}()\n        except Exception:\n            if tries >= 3:\n                raise", fixed: "tries = 0\n    while True:\n        tries += 1\n        try:\n            return {a}()\n        except Exception:\n            if tries >= MAX_ATTEMPTS:\n                raise" },
      { old: "last = None\n    for _ in range(1, 4):\n        try:\n            return {a}()\n        except Exception as error:\n            last = error\n    raise last", fixed: "last = None\n    for _ in range(MAX_ATTEMPTS):\n        try:\n            return {a}()\n        except Exception as error:\n            last = error\n    raise last" },
      { old: "limit = 3\n    for attempt in range(limit):\n        try:\n            return {a}()\n        except Exception:\n            if attempt + 1 == limit:\n                raise", fixed: "limit = MAX_ATTEMPTS\n    for attempt in range(limit):\n        try:\n            return {a}()\n        except Exception:\n            if attempt + 1 == limit:\n                raise" },
      { old: "attempts_left = 3\n    while attempts_left:\n        attempts_left -= 1\n        try:\n            return {a}()\n        except Exception:\n            if not attempts_left:\n                raise", fixed: "attempts_left = MAX_ATTEMPTS\n    while attempts_left:\n        attempts_left -= 1\n        try:\n            return {a}()\n        except Exception:\n            if not attempts_left:\n                raise" },
      { old: "errors = []\n    while len(errors) < 3:\n        try:\n            return {a}()\n        except Exception as error:\n            errors.append(error)\n    raise errors[-1]", fixed: "errors = []\n    while len(errors) < MAX_ATTEMPTS:\n        try:\n            return {a}()\n        except Exception as error:\n            errors.append(error)\n    raise errors[-1]" },
    ],
    setup: "calls = [0]\ndef make(n):\n    def op():\n        calls[0] += 1\n        if calls[0] <= n:\n            raise ValueError('down')\n        return 'ok'\n    return op\ndef run(f, n):\n    calls[0] = 0\n    try:\n        return (f(make(n)), calls[0])\n    except ValueError:\n        return ('raised', calls[0])\n",
    checks: ["run(f, 4) == ('ok', 5)", "run(f, 99) == ('raised', 5)", "run(f, 0) == ('ok', 1)"],
    decoys: [
      { name: "poll_status", body: "def poll_status(op):\n    results = []\n    for _ in range(3):\n        results.append(op())\n    return results\n", check: "len(f(lambda: 1)) == 3" },
      { name: "three_way_split", body: "def three_way_split(items):\n    size = len(items) // 3\n    return [items[:size], items[size:2 * size], items[2 * size:]]\n", check: "len(f(list(range(9)))) == 3" },
      { name: "warm_cache", body: "def warm_cache(load):\n    tries = 0\n    while tries < 3:\n        tries += 1\n        load(tries)\n    return tries\n", check: "f(lambda n: n) == 3" },
    ],
    prompt: "Calls to outside services now get 5 attempts in total instead of 3. The number is `MAX_ATTEMPTS` in `app/core/retry.py`. Several functions in this repository retry a call with 3 attempts, each written its own way. Change each of them to make `MAX_ATTEMPTS` attempts in total and raise the last error when every attempt fails. Loops that run 3 times for another reason, such as polling or warming a cache, must not change.",
  },
};

/**
 * Renders one function from a template with the argument name filled in.
 * @param name - the function name
 * @param arg - the argument name
 * @param body - the body, with {a} for the argument
 */
function renderFunction(name, arg, body) {
  return `def ${name}(${arg}):\n    ${body.replaceAll("{a}", arg)}\n`;
}

/**
 * Inserts a function into a filler module at a random position among its functions.
 * @param r - the random source
 * @param module - the filler module text
 * @param fn - the function text
 */
function insertFunction(r, module, fn) {
  const parts = module.split("\n\n\ndef ");
  const at = r.int(1, parts.length);
  parts.splice(at, 0, fn.replace(/^def /, ""));
  return parts.join("\n\n\ndef ");
}

/**
 * Builds a search task: the files, the places, the decoys, the prompt, the checks and the fixed files.
 * @param r - the task's random source
 * @param params - { variant, files, places, decoys }
 */
export function buildSearch(r, params) {
  const v = VARIANTS[params.variant];
  const used = new Set();
  const paths = modulePaths(r, params.files);
  const files = { ...packageFiles([...paths, v.constFile]) };
  for (const p of paths) files[p] = fillerModule(r, p.split("/")[1], used, r.int(3, 7));
  files[v.constFile] = `"""Shared constants."""\n\n${v.constLine}`;
  const formIdx = r.sample([...v.forms.keys()], params.places);
  const names = r.sample(v.names, params.places);
  const args = r.sample(v.args, params.places);
  const hosts = r.sample(paths, params.places + params.decoys);
  const places = formIdx.map((fi, i) => ({ form: v.forms[fi], name: v.forms[fi].name || names[i], arg: v.forms[fi].arg || args[i], file: hosts[i] }));
  const decoys = r.sample(v.decoys, params.decoys).map((d, i) => ({ ...d, file: hosts[params.places + i] }));
  const fixedFiles = {};
  const constModule = v.constFile.replace(/\.py$/, "").replaceAll("/", ".");
  for (const place of places) {
    const old = renderFunction(place.name, place.arg, place.form.old);
    const fixed = renderFunction(place.name, place.arg, place.form.fixed || v.fixed);
    const header = place.form.imports || "";
    files[place.file] = header + insertFunction(r, files[place.file], old);
    fixedFiles[place.file] = `from ${constModule} import ${v.constName}\n` + files[place.file].replace(old, fixed);
  }
  for (const decoy of decoys) files[decoy.file] = insertFunction(r, files[decoy.file], decoy.body);
  const module = (file) => file.replace(/\.py$/, "").replaceAll("/", ".");
  const checks = [
    ...places.flatMap((p) => (p.form.checks || v.checks).map((expr, i) => ({ label: `${p.name} ${i + 1}`, module: module(p.file), func: p.name, setup: v.setup, expr }))),
    ...decoys.map((d) => ({ label: `${d.name} unchanged`, module: module(d.file), func: d.name, expr: d.check })),
  ];
  const prompt = `${v.prompt} Do not rename or move any function. Tests that are not in the repository call each function you change and each function that must stay the same.`;
  const constant = { file: v.constFile, name: v.constName, line: v.constLine.trim().split("\n").pop() };
  return { prompt, files, fixedFiles, checks, constant, placeFiles: places.map((p) => ({ file: p.file, name: p.name })), places: places.map((p) => `${p.file}:${p.name}`) };
}
