'use strict';
const {Plugin} = require('obsidian');

// Keep persisted IDs independent of translations and picker order.
//              name             paper      ink        muted      rule       Quiz       Recall     radius
const palette = [
  ['a', '磨砂亚克力', '#28273e', '#faf9ff', '#ccc9e7', '#565871', '#ceb5ff', '#75f2ce', 12],
  ['b', '碳纤维',     '#17181c', '#f5f4fa', '#bdbec8', '#494950', '#b99aff', '#75edc2',  6],
  ['c', '拉丝钛金属', '#d7d9dd', '#1e2029', '#474954', '#989da5', '#6436ad', '#006250', 14],
  ['d', '结构主义',   '#171c23', '#f6f6fa', '#b6bdca', '#485260', '#c5aeff', '#82e5bd',  2],
  ['e', '瑞士网格',   '#fcfaf5', '#141311', '#54514c', '#c4c1bb', '#c12819', '#c12819',  0],
  ['f', '包豪斯',     '#f5eedc', '#191815', '#5e5548', '#c6bcaa', '#be321e', '#1647a0',  0],
  ['g', '书页批注',   '#f6efdc', '#35291e', '#685949', '#cfc1a4', '#a03529', '#235670',  4],
  ['h', '地铁导视',   '#0b131f', '#ffffff', '#bbc8d7', '#404e60', '#ffd43a', '#40ddd2',  8],
  ['i', '琥珀终端',   '#20190f', '#ffce87', '#e4b677', '#735332', '#ffc06b', '#ffcb89',  1],
  ['j', '航天手册',   '#f5f4eb', '#121f34', '#475467', '#c6c8bf', '#ca3020', '#ca3020',  3],
  ['k', '光谱条带',   '#212337', '#fff3df', '#d1ccca', '#505164', '#ffac60', '#7cddc9', 18],
  ['l', '复古座舱',   '#e5dfce', '#26251f', '#504e42', '#a9a28f', '#ac3b0e', '#116553',  5],
  ['m', '落日航线',   '#242639', '#fff2de', '#ccc9d3', '#505265', '#ffae6d', '#7be1cf',  6],
  ['n', '日光胶片',   '#f3ecde', '#242733', '#58564e', '#b6ac9a', '#ac421a', '#00685f',  6],
  ['o', '深海电台',   '#1d343b', '#f4f2e7', '#c0d1d2', '#526970', '#ffb26f', '#80e7cc',  5]
];

const skins = palette.map(([key, title, bg, text, muted, line, quiz, recall, radius]) => {
  const dark = 'abdhikmo'.includes(key);
  return {
    api: 1, id: 'rounds-skins.' + key, name: key.toUpperCase() + ' · ' + title,
    // Leave views unset. Native renderers own gestures, progress, accessible
    // names, rich content, mark preferences and the lifecycle of each editor.
    variables: {
      '--rr-bg': bg, '--rr-text': text, '--rr-muted': muted, '--rr-line': line,
      '--rr-quiz': quiz, '--rr-recall': recall, '--rr-accent': quiz, '--rr-solid': quiz,
      '--rr-radius': radius + 'px', '--rr-on': dark ? '#171824' : '#ffffff',
      '--rr-scheme': dark ? 'dark' : 'light',
      '--rr-wrong': dark ? '#ff948f' : '#ad2426',
      '--rr-correct': dark ? '#7de6b0' : '#096444',
      '--rr-warning': dark ? '#ffc685' : '#984611'
    }
  };
});

module.exports = class RoundsSkins extends Plugin {
  onload() {
    const workspace = this.app.workspace;
    let current;
    const removers = [];
    function disconnect() {
      current = undefined;
      for (const remove of removers.splice(0)) remove();
    }
    function connect(api) {
      if (api?.version !== 1 || api === current) return;
      disconnect();
      current = api;
      try {
        for (const skin of skins) removers.push(api.registerSkin(skin));
      } catch (error) {
        disconnect();
        console.error('Rounds Skins could not register the collection', error);
      }
    }
    this.register(disconnect);
    this.registerEvent(workspace.on('rounds:skins-ready:v1', connect));
    workspace.trigger('rounds:skins:v1', connect);
  }
};
