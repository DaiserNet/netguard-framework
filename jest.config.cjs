module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/test/unit'],
  testMatch: ['**/*.spec.ts'],
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
  clearMocks: true,
  restoreMocks: true,
  collectCoverageFrom: [
    'src/config/environment.ts',
    'src/modules/health/application/**/*.ts',
    'src/modules/health/infrastructure/**/*.ts',
    'src/shared/infrastructure/http/health.controller.ts',
    'src/shared/infrastructure/mqtt/mqtt.service.ts',
    'src/modules/audits/application/strategies/**/*.ts',
    'src/shared/infrastructure/mqtt/mqtt.options.ts',
  ],
  coverageDirectory: 'coverage',
};
