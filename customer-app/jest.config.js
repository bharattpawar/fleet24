module.exports = {
  testEnvironment: 'node',
  globals: { __DEV__: false },
  moduleNameMapper: {
    '^expo-constants$': '<rootDir>/test/expo-constants-mock.js',
    '^expo-haptics$': '<rootDir>/test/expo-haptics-mock.js',
    '^expo-image$': '<rootDir>/test/expo-image-mock.js',
    '^expo-splash-screen$': '<rootDir>/test/expo-splash-screen-mock.js',
    '^react-native$': '<rootDir>/test/react-native-mock.js',
  },
  transform: {
    '^.+\\.(js|jsx|ts|tsx)$': 'babel-jest',
  },
  transformIgnorePatterns: [
    'node_modules/(?!(\\.pnpm|expo|@expo|expo-modules-core|@unimodules)/)',
  ],
};
