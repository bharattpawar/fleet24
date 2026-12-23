const test = require('node:test');
const assert = require('node:assert/strict');
const { load, recordingReact, nodes, textOf, reactNative, theme } = require('./load-component.js');
const onboarding = require('../src/utils/riderOnboarding.ts');
const riderDisplay = require('../src/utils/riderDisplay.ts');
const { startupTiming } = require('../src/utils/startupCycle.ts');

const settled = () => new Promise((resolve) => setImmediate(resolve));

/** Keeps state between renders, in the order the hooks are called. */
function mount(file, name, dependencies, props = {}) {
  const slots = [];
  let at = 0;
  const react = {
    ...recordingReact([]),
    useState: (initial) => {
      const slot = at++;
      if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? initial() : initial;
      return [slots[slot], (value) => { slots[slot] = typeof value === 'function' ? value(slots[slot]) : value; }];
    },
  };
  const component = load(file, { react, ...dependencies })[name];
  const draw = () => { at = 0; return component(props); };
  const find = (match) => [...nodes(draw()), ...nodes(footer())].find(match);
  const footer = () => { const frame = nodes(draw()).find((n) => n.type === 'SetupFrame'); return frame?.props.footer; };
  return {
    draw, find,
    text: () => `${textOf(draw())} | ${textOf(footer())}`,
    button: (title) => find((n) => n.type === 'BigButton' && n.props.title === title),
    link: (words) => find((n) => n.type === 'Button' && textOf(n).includes(words)),
    field: (label) => find((n) => (n.props.accessibilityLabel ?? n.props.label) === label),
    frame: () => nodes(draw()).find((n) => n.type === 'SetupFrame'),
  };
}

const base = {
  'react-native': { ...reactNative, KeyboardAvoidingView: 'KeyboardAvoidingView' },
  'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
  '../theme/appStyles': theme.appStyles, '../theme/tokens': theme.tokens,
  '../components/SetupFrame': { SetupFrame: 'SetupFrame', SetupError: 'Text' },
  '../components/motion/PushIn': { PushIn: 'PushIn' },
  '../components/ui/Button': { Button: 'BigButton' }, '../components/ui/Field': { Field: 'Field' },
  '../utils/riderOnboarding': onboarding, '../utils/riderDisplay': riderDisplay,
};

class ApiError extends Error { constructor(message, status) { super(message); this.status = status; } }

function login({ requestOtp, loginWithOtp = async () => {}, isPreview = false, secondsLeft = 0 }) {
  const calls = { sent: [], verified: [], shakes: 0, back: null, waitUntil: [] };
  const screen = mount('screens/RiderLoginScreen.tsx', 'RiderLoginScreen', {
    ...base,
    '../api/client': { ApiError }, '../api/mockData': { IS_MOCK_LOGIN_ENABLED: isPreview },
    '../api/riderApi': { riderApi: { requestOtp: requestOtp ?? (async (phone) => { calls.sent.push(phone); return { cooldownSeconds: 60 }; }) } },
    '../components/ui/CodeInput': { CodeInput: 'CodeInput', CODE_LENGTH: 6 },
    '../context/RiderAuthContext': { useRiderAuth: () => ({ loginWithMock: async () => {}, loginWithOtp: async (...given) => { calls.verified.push(given); return loginWithOtp(...given); } }) },
    '../hooks/useBackPress': { useBackPress: (onBack) => { calls.back = onBack; } },
    '../hooks/useSecondsLeft': { useSecondsLeft: (time) => { calls.waitUntil.push(time); return secondsLeft; } },
    '../hooks/useShake': { useShake: () => ({ shake: () => { calls.shakes += 1; }, shakeStyle: {} }) },
  });
  const code = () => screen.find((n) => n.type === 'CodeInput');
  const toCode = async (phone = '9876543210') => {
    screen.field('Mobile number').props.onChangeText(phone);
    await screen.button('Continue').props.onPress();
    await settled();
  };
  return { screen, calls, code, toCode };
}

test('a short number is refused before anything is sent', async () => {
  const { screen, calls, toCode } = login({});
  await toCode('98765');
  assert.deepEqual(calls.sent, []);
  assert.equal(screen.field('Mobile number').props.error, 'Please enter a valid 10-digit mobile number.');
});

test('the sixth digit signs in once, by itself', async () => {
  const { calls, code, toCode } = login({});
  await toCode();
  assert.deepEqual(calls.sent, ['+919876543210']);
  code().props.onChange('12345');
  assert.equal(calls.verified.length, 0);
  code().props.onChange('123456');
  code().props.onChange('123456');
  await settled();
  assert.deepEqual(calls.verified, [['+919876543210', '123456']]);
});

test('a wrong code shakes, says so and is cleared; a lost connection keeps the code', async () => {
  const wrong = login({ loginWithOtp: async () => { throw new ApiError('Invalid code', 401); } });
  await wrong.toCode();
  wrong.code().props.onChange('123456');
  await settled();
  assert.equal(wrong.calls.shakes, 1);
  assert.match(wrong.screen.text(), /Invalid code/);
  assert.equal(wrong.code().props.value, '');

  const offline = login({ loginWithOtp: async () => { throw new Error('Network request failed'); } });
  await offline.toCode();
  offline.code().props.onChange('123456');
  await settled();
  assert.equal(offline.code().props.value, '123456');
});

test('sending the code again waits for the time the server gave', async () => {
  const waiting = login({ secondsLeft: 42 });
  await waiting.toCode();
  assert.match(waiting.screen.text(), /Send again in 42 s/);
  assert.equal(waiting.screen.link('Send the code again'), undefined);
  assert.ok(waiting.calls.waitUntil.at(-1) > Date.now() + 55_000);

  const ready = login({});
  await ready.toCode();
  await ready.screen.link('Send the code again').props.onPress();
  assert.equal(ready.calls.sent.length, 2);
});

test('Android back goes from the code to the number, and from the number out of the app', async () => {
  const { screen, calls, toCode } = login({});
  await toCode();
  screen.draw();
  assert.equal(calls.back(), true);
  assert.equal(screen.field('Mobile number').props.value, '9876543210');
  assert.equal(calls.back(), false);
});

test('the offline preview is offered only in development', () => {
  assert.equal(login({}).screen.link('Open offline preview'), undefined);
  assert.ok(login({ isPreview: true }).screen.link('Open offline preview'));
});

function register(props = {}) {
  const calls = { sent: [], back: null, submitted: 0, asked: [] };
  const screen = mount('screens/RiderRegistrationScreen.tsx', 'RiderRegistrationScreen', {
    ...base,
    '../components/VehiclePicker': { VehiclePicker: 'VehiclePicker' },
    '../components/ui/ConfirmSheet': { confirm: (ask) => calls.asked.push(ask) },
    '../context/RiderAuthContext': { useRiderAuth: () => ({ registerRider: async (payload) => { calls.sent.push(payload); }, logout: () => {} }) },
    '../hooks/useBackPress': { useBackPress: (onBack) => { calls.back = onBack; } },
  }, { onSubmitted: () => { calls.submitted += 1; }, ...props });
  return { screen, calls };
}

test('sign-up goes in three steps, keeps the answers and sends the same details as before', async () => {
  const { screen, calls } = register();
  const step = () => textOf(screen.frame().props.progress);
  screen.button('Continue').props.onPress();
  assert.match(step(), /Step 1 of 3: You/, 'an empty name does not go on');
  assert.ok(screen.field('Full name').props.error);

  screen.field('Full name').props.onChangeText('Asha Devi');
  screen.button('Continue').props.onPress();
  assert.match(step(), /Step 2 of 3: Vehicle/);
  screen.find((n) => n.type === 'VehiclePicker').props.onChange('scooter');
  screen.button('Continue').props.onPress();
  assert.match(step(), /Step 3 of 3: Documents/);

  screen.button('Submit application').props.onPress();
  assert.ok(screen.field('Vehicle number').props.error && screen.field('Driving licence number').props.error);
  assert.equal(calls.sent.length, 0);

  assert.equal(calls.back(), true);
  assert.equal(screen.find((n) => n.type === 'VehiclePicker').props.value, 'scooter');
  screen.frame().props.onBack();
  assert.equal(screen.field('Full name').props.value, 'Asha Devi');
  assert.equal(calls.back(), false, 'the first step leaves the app');

  screen.button('Continue').props.onPress();
  screen.button('Continue').props.onPress();
  screen.field('Vehicle number').props.onChangeText('up16ab1234');
  screen.field('Driving licence number').props.onChangeText('up1620200012345');
  screen.button('Submit application').props.onPress();
  await settled();
  assert.deepEqual({ ...calls.sent[0] }, onboarding.toRiderProfilePayload({ fullName: 'Asha Devi', vehicleType: 'scooter', vehicleNumber: 'up16ab1234', licenseNumber: 'up1620200012345' }));
  assert.equal(calls.submitted, 1);
});

test('every field of the form belongs to exactly one step', () => {
  assert.deepEqual(onboarding.REGISTRATION_STEPS.flatMap(({ fields }) => fields).sort(), ['fullName', 'licenseNumber', 'vehicleNumber', 'vehicleType']);
  assert.equal(onboarding.firstStepWithError({ licenseNumber: 'x', fullName: 'y' }), 0);
  assert.equal(onboarding.firstStepWithError({}), null);
});

const status = (profile, refreshProfile = async () => profile) => mount('screens/RiderApplicationStatusScreen.tsx', 'RiderApplicationStatusScreen', {
  ...base, '../context/RiderAuthContext': { useRiderAuth: () => ({ profile, refreshProfile, logout: () => {} }) },
}, { onEditApplication: () => {} });

test('the status screen says where the application is and what happens next', async () => {
  const waiting = status({ verificationStatus: 'pending', fullName: 'Asha' });
  assert.match(waiting.text(), /checking your application/);
  assert.match(waiting.text(), /What happens next/);
  assert.match(waiting.text(), /Vehicle number \| Not added/);
  await waiting.button('Check now').props.onPress();
  assert.match(waiting.text(), /Not approved yet/);

  const lost = status({ verificationStatus: 'pending' }, async () => null);
  await lost.button('Check now').props.onPress();
  assert.match(lost.text(), /Could not check right now/);
});

test('a rejected rider sees the reason only when there is one', () => {
  assert.match(status({ verificationStatus: 'rejected', rejectionReason: 'Photo is not clear' }).text(), /What to change \| Photo is not clear/);
  const silent = status({ verificationStatus: 'rejected' });
  assert.doesNotMatch(silent.text(), /What to change/);
  assert.ok(silent.button('Edit and apply again'));
});

test('the launch screen holds for 800 ms at least', () => {
  assert.equal(startupTiming.minimum, 800);
});
