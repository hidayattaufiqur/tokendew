(function (F) {
  'use strict';

  F.INK = '#2a1d33';
  F.C = {
    wood: ['#45293a', '#6b3f3a', '#955c42', '#bd8650', '#e2b877', '#f6dda6'],
    roof: ['#5c2140', '#8c3145', '#bd4a45', '#e07650', '#f4a968'],
    slate: ['#1f3247', '#2d5060', '#3f7577', '#62a08c', '#98cba6'],
    stone: ['#3a3a55', '#5a5f7c', '#858da3', '#b4bcc4', '#e4e6e0'],
    plaster: ['#a9806a', '#d3ad88', '#efd5ab', '#fbeccb'],
    soil: ['#472a37', '#66403c', '#855848', '#a87758'],
    path: ['#8b6650', '#b08a62', '#cfae7c', '#e6cd9b'],
    sand: ['#b28c66', '#d8b985', '#efd9a6', '#fbefcb'],
    water: ['#22457c', '#2c62a0', '#3a86bd', '#5cb2cf', '#a5e3de', '#eefcf3'],
    snow: ['#8aa2cc', '#b4c8e4', '#d9e6f3', '#fbfdff'],
    metal: ['#3b3f58', '#666d88', '#a0a9ba', '#dbe2e6'],
    gold: ['#a8612f', '#dd9a3b', '#f9cf5a', '#fff2a8'],
    fire: ['#b8323a', '#ee6a32', '#fbb040', '#fff1a0'],
    bamboo: ['#2f5b45', '#4d8a4c', '#82b553', '#bcd96c'],
    leafDark: '#2b5a44',
    white: '#fdf8ec',
    alarm: '#ffd23f'
  };

  F.HARNESS = {
    claude: { ramp: ['#7a3035', '#b54f31', '#e67f3c', '#fbb26a'], label: 'Claude Code' },
    opencode: { ramp: ['#1a4a5c', '#1f7a7c', '#2fae9d', '#82e2c8'], label: 'OpenCode' },
    antigravity: { ramp: ['#2b3a80', '#3a5fbd', '#5a93ea', '#a2cffa'], label: 'Antigravity' },
    hermes: { ramp: ['#25202f', '#3b3547', '#5b5469', '#8b8499'], label: 'Hermes' },
    other: { ramp: ['#47345f', '#6d5291', '#9a7cba', '#cdb5df'], label: 'Other' }
  };
  F.harnessOf = name => F.HARNESS[name] || F.HARNESS.other;

  F.PROVIDER = {
    claude: { ramp: F.HARNESS.claude.ramp, crop: 'carrot', lines: ['Claude'] },
    gemini: { ramp: F.HARNESS.antigravity.ramp, crop: 'grape', lines: ['Gemini'] },
    commandcode: { ramp: ['#1f4f3c', '#2f7a3f', '#58a83f', '#a9d765'], crop: 'melon', lines: ['Command', 'Code'] }
  };

  F.SEASONS = {
    spring: {
      grass: ['#3b8055', '#56a35a', '#77bd5e', '#9ad36b', '#c8ea8a'],
      leaf: ['#2d6650', '#418a52', '#68af55', '#9acf62', '#d0ec8c'],
      accent: ['#a34a7c', '#d873a0', '#f3a2bd', '#fccbd5', '#fff0ee'],
      flowers: ['#fbe35f', '#f69ac0', '#ffffff', '#b99cf0']
    },
    summer: {
      grass: ['#2c7350', '#3f9152', '#5bac53', '#7fc45a', '#b0dc70'],
      leaf: ['#1f5548', '#2f774b', '#4a9a4c', '#78bb51', '#b4db68'],
      accent: ['#1f5548', '#32804d', '#53a44e', '#86c455', '#c2e36f'],
      flowers: ['#ffd84a', '#f2685c', '#ffffff', '#7f8df2']
    },
    autumn: {
      grass: ['#75703c', '#989146', '#b4a44d', '#ccb85c', '#e6d584'],
      leaf: ['#6e2f3c', '#a8443a', '#d86c37', '#f09b41', '#fbcd63'],
      accent: ['#5f2440', '#97303f', '#cc4a3b', '#ea7740', '#f8ab55'],
      flowers: ['#e8793a', '#c9453d', '#f5d873', '#8f5a9b']
    },
    winter: {
      grass: ['#a6bbdb', '#c3d4e9', '#dae6f2', '#edf4f9', '#ffffff'],
      leaf: ['#1f4350', '#2c5f5c', '#417f68', '#669d78', '#9bc49a'],
      accent: ['#1f4350', '#2c5f5c', '#417f68', '#669d78', '#9bc49a'],
      flowers: ['#d3485a', '#8fb0dd', '#ffffff', '#6f8fc8']
    }
  };

  F.seasonOfMonth = month => ['winter', 'winter', 'spring', 'spring', 'spring', 'summer',
    'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'][month];
})(window.Farm);
