const shared = require('./animated-mock');

module.exports = {
  ...shared,
  Platform: {
    OS: 'ios',
    select: (obj) => obj.ios || obj.default,
  },
  StyleSheet: {
    create: (styles) => styles,
    absoluteFill: {},
  },
  Dimensions: {
    get: () => ({ width: 375, height: 812 }),
  },
  View: 'View',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  Switch: 'Switch',
  ScrollView: 'ScrollView',
  ActivityIndicator: 'ActivityIndicator',
  Alert: {
    alert: () => {},
  },
  AppState: {
    addEventListener: () => ({ remove: () => {} }),
  },
};

