// The bug of the week: everybody looks for the same hidden mistake. All of them are written by hand.
// test/hunt.test.ts runs each one: with the line as it is the proof fails, with the right line it
// passes, so there really is one bug and it really is there.
type Raw = { id: string; language: 'python' | 'javascript'; title: string; story: string; code: string; wrong: string; right: string; why: string; proof: [call: string, expected: string][] };
export type Bug = Raw & { line: number };

const RAW: Raw[] = [
  {
    id: 'library-fine', language: 'python', title: 'The greedy library',
    story: 'A library charges ₹2 for each of the first 7 late days, then ₹5 for each day after that. Some readers pay far too much.',
    code: `RATE = 2
LATE_RATE = 5
MOST = 300


def fine_for(due, returned):
    """Days are counted from the start of the year."""
    late = returned - due
    if late <= 0:
        return 0
    first = min(late, 7)
    fine = first * RATE
    if late > 7:
        fine += late * LATE_RATE
    return min(fine, MOST)


def total_fines(loans):
    return sum(fine_for(due, returned) for due, returned in loans)
`,
    wrong: '        fine += late * LATE_RATE', right: '        fine += (late - 7) * LATE_RATE',
    why: 'After the first week the higher rate should count only for the days after the seventh. This line charges it for all late days, so the first seven are paid twice.',
    proof: [['fine_for(10, 9)', '0'], ['fine_for(10, 15)', '10'], ['fine_for(10, 20)', '29'], ['total_fines([(1, 9), (1, 2)])', '21']],
  },
  {
    id: 'cart-coupon', language: 'javascript', title: 'The coupon that spreads',
    story: 'A shop shows the price with a coupon next to the normal price. Once somebody has looked at the coupon price, the normal price is lower too.',
    code: `const COUPONS = { DIWALI: 20, STUDENT: 10 };

function priceOf(cart) {
  return cart.reduce((sum, item) => sum + item.price * item.count, 0);
}

function percentOff(code) {
  return COUPONS[code] ?? 0;
}

function withCoupon(cart, code) {
  const off = percentOff(code);
  const copy = [...cart];
  for (const item of copy) {
    item.price = item.price * (100 - off) / 100;
  }
  return copy;
}

function compare(cart, code) {
  const reduced = priceOf(withCoupon(cart, code));
  return { normal: priceOf(cart), reduced };
}
`,
    wrong: '  const copy = [...cart];', right: '  const copy = cart.map((item) => ({ ...item }));',
    why: 'The dots copy the list, but not the items in it. Both lists hold the same items, so changing a price in the copy changes the real cart.',
    proof: [["compare([{ price: 100, count: 2 }], 'DIWALI')", '({ normal: 200, reduced: 160 })'], ["compare([{ price: 50, count: 1 }], 'NONE')", '({ normal: 50, reduced: 50 })']],
  },
  {
    id: 'seat-rows', language: 'python', title: 'The row without a name',
    story: 'A stadium names its rows A to Z, then AA, AB and so on, like a spreadsheet. The people in the first row have tickets without a letter.',
    code: `LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"


def row_name(number):
    name = ""
    while number > 1:
        number, rest = divmod(number - 1, 26)
        name = LETTERS[rest] + name
    return name


def seat(row, place):
    if row < 1 or place < 1:
        raise ValueError("rows and places start at 1")
    return f"{row_name(row)}{place:02d}"


def block(rows, places):
    return [seat(r, p) for r in range(1, rows + 1) for p in range(1, places + 1)]
`,
    wrong: '    while number > 1:', right: '    while number > 0:',
    why: 'The loop has to go on while anything is left. With "> 1" it stops one step early whenever the number has become 1, so an A at the front is lost.',
    proof: [['seat(1, 5)', '"A05"'], ['seat(26, 1)', '"Z01"'], ['seat(27, 1)', '"AA01"'], ['block(2, 2)', '["A01", "A02", "B01", "B02"]']],
  },
  {
    id: 'quiz-order', language: 'javascript', title: 'Nine beats ten',
    story: 'A quiz shows the three best players. Somebody with 9 points stands above somebody with 10.',
    code: `function parseLine(line) {
  const [name, points] = line.split(':');
  return { name: name.trim(), points: points.trim() };
}

function byPoints(a, b) {
  if (a.points === b.points) return a.name.localeCompare(b.name);
  return a.points > b.points ? -1 : 1;
}

function best(lines, howMany = 3) {
  return lines
    .filter((line) => line.includes(':'))
    .map(parseLine)
    .sort(byPoints)
    .slice(0, howMany)
    .map((player, i) => \`\${i + 1}. \${player.name}\`);
}
`,
    wrong: '  return { name: name.trim(), points: points.trim() };', right: '  return { name: name.trim(), points: Number(points) };',
    why: 'The points stay text. Texts are compared letter by letter, and "9" comes after "1", so "9" is more than "10". The comparison itself is fine once it gets numbers.',
    proof: [["best(['Asha: 9', 'Ravi: 10', 'Mina: 100'])", "['1. Mina', '2. Ravi', '3. Asha']"], ["best(['B: 5', 'A: 5', 'no points'])", "['1. A', '2. B']"]],
  },
  {
    id: 'attendance', language: 'python', title: 'Present before they arrive',
    story: 'Each class starts with an empty register. The second class of the day already has the students of the first one.',
    code: `def clean(name):
    return " ".join(name.split()).title()


def open_register(names, register={}):
    for name in names:
        register[clean(name)] = "present"
    return register


def absent(register, everyone):
    return [n for n in map(clean, everyone) if n not in register]


def day(classes):
    """How many are present in each class."""
    return [len(open_register(names)) for names in classes]
`,
    wrong: 'def open_register(names, register={}):', right: 'def open_register(names, register=None):\n    register = {} if register is None else register',
    why: 'A default value is made once, when the function is defined, and not at each call. Every class that gives no register writes into the same one.',
    proof: [['day([["asha", "ravi"], ["mina"]])', '[2, 1]'], ['day([[" asha  roy "], []])', '[1, 0]'], ['absent({"Asha": "present"}, ["asha", "ravi"])', '["Ravi"]']],
  },
  {
    id: 'bus-times', language: 'javascript', title: 'The last bus',
    story: 'nextBus gives the first bus that leaves at or after a time. People who arrive after the last bus are told to take one that left in the morning.',
    code: `const toMinutes = (time) => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

function nextBus(times, now) {
  let low = 0;
  let high = times.length;
  const wanted = toMinutes(now);
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (toMinutes(times[middle]) < wanted) low = middle + 1;
    else high = middle;
  }
  return times[low % times.length] ?? 'no more buses today';
}

function wait(times, now) {
  const bus = nextBus(times, now);
  return bus.includes(':') ? toMinutes(bus) - toMinutes(now) : null;
}
`,
    wrong: "  return times[low % times.length] ?? 'no more buses today';", right: "  return times[low] ?? 'no more buses today';",
    why: 'After the last bus, low is one past the end of the list. That is right, and means "none". The % turns it into 0, which is the first bus of the day.',
    proof: [["nextBus(['06:30', '09:00', '18:15'], '08:10')", "'09:00'"], ["nextBus(['06:30', '18:15'], '18:15')", "'18:15'"], ["nextBus(['06:30', '18:15'], '20:00')", "'no more buses today'"], ["wait(['06:30'], '07:00')", 'null']],
  },
  {
    id: 'split-bill', language: 'python', title: 'The missing paisa',
    story: 'Friends split a bill. All shares together must be exactly the bill, but sometimes a few paise are missing.',
    code: `def to_paise(rupees):
    return round(rupees * 100)


def split(bill, people):
    """The shares in paise. Whoever comes first pays a paisa more if it does not come out even."""
    if people < 1:
        raise ValueError("somebody has to pay")
    paise = to_paise(bill)
    share, left = divmod(paise, people)
    shares = [share] * people
    for i in range(left - 1):
        shares[i] += 1
    return shares


def summary(bill, names):
    return dict(zip(names, split(bill, len(names))))
`,
    wrong: '    for i in range(left - 1):', right: '    for i in range(left):',
    why: 'If 2 paise are left over, two people have to pay one more. range(left - 1) goes one round too few, so one paisa is always lost when it does not come out even.',
    proof: [['split(100, 3)', '[3334, 3333, 3333]'], ['sum(split(10.01, 7))', '1001'], ['split(10, 2)', '[500, 500]'], ['summary(0.05, ["a", "b"])', '{"a": 3, "b": 2}']],
  },
  {
    id: 'login-lock', language: 'javascript', title: 'The lock that never opens',
    story: 'After 3 wrong passwords in a row a person is locked out. Some are locked out although they signed in correctly in between.',
    code: `const MOST = 3;

function createGate(passwords) {
  const wrong = new Map();

  function signIn(name, password) {
    const failed = wrong.get(name) ?? 0;
    if (failed >= MOST) return 'locked';
    if (passwords[name] !== password) {
      wrong.set(name, failed + 1);
      return 'wrong';
    }
    wrong.set(name, failed);
    return 'welcome';
  }

  return { signIn };
}

function replay(passwords, attempts) {
  const gate = createGate(passwords);
  return attempts.map(([name, password]) => gate.signIn(name, password));
}
`,
    wrong: '    wrong.set(name, failed);', right: '    wrong.delete(name);',
    why: 'A correct password should start the count again from zero. This line writes back the old count, so wrong attempts from last month still add up.',
    proof: [["replay({ a: '1' }, [['a', 'x'], ['a', 'x'], ['a', '1'], ['a', 'x'], ['a', '1']])", "['wrong', 'wrong', 'welcome', 'wrong', 'welcome']"], ["replay({ a: '1' }, [['a', 'x'], ['a', 'x'], ['a', 'x'], ['a', '1']])", "['wrong', 'wrong', 'wrong', 'locked']"]],
  },
];
export const BUGS: Bug[] = RAW.map((b) => ({ ...b, line: b.code.split('\n').indexOf(b.wrong) + 1 }));

// 2026-W52: weeks start on Monday, in UTC, and belong to the year most of their days are in.
export function weekOf(now = new Date()): string {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const week = Math.ceil(((day.getTime() - Date.UTC(day.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
// Counted in weeks since 1970, so the turn of the year skips nothing.
export const bugOf = (now = new Date()): Bug => BUGS[Math.floor((Math.floor(now.getTime() / 86_400_000) + 3) / 7) % BUGS.length];
export const nextMonday = (now = new Date()): string => new Date((Math.floor((Math.floor(now.getTime() / 86_400_000) + 3) / 7) * 7 + 4) * 86_400_000).toISOString();
