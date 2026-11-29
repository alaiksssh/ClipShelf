import { t } from './i18n.js';
import { keyOf } from './keys.js';

const both = (a, b) => `${keyOf(a)} / ${keyOf(b)}`;

// Every shortcut of the app, grouped as on screen, with the keys the user chose. Keys without
// words, such as "B", show as they are.
export const shortcutList = () => [
  [t('sc.playback'), [
    [keyOf('playPause'), t('sc.playPause')],
    ['← →', t('sc.frames')],
    ['Ctrl + ← →', t('sc.skip')],
    [keyOf('sound'), t('sc.muteAll')],
    [t('key.homeEnd'), t('sc.ends')],
    [t('sc.dragTimeKey'), t('sc.dragTime')],
    [t('sc.clickTimeKey'), t('sc.clickTime')],
  ]],
  [t('moments.title'), [
    ['Ctrl + ↑ ↓', t('sc.moments')],
    [keyOf('mark'), t('sc.mark')],
    [t('key.dblclick'), t('sc.nameMoment')],
  ]],
  [t('sc.montage'), [
    [`${keyOf('toolSelect')} / ${keyOf('toolRazor')} / ${keyOf('toolRange')}`, t('sc.tools')],
    [keyOf('toolRazorTrack'), t('sc.razorTrack')],
    [keyOf('split'), t('sc.split')],
    [both('zoneStart', 'zoneEnd'), t('sc.zone')],
    [t('key.clearZone'), t('zone.remove')],
    [t('sc.dragEndKey'), t('sc.dragEnd')],
    ['↑ ↓', t('sc.cuts')],
    [t('key.drag'), t('sc.move')],
    [t('sc.pullKey'), t('sc.pull')],
    [t('sc.shiftPullKey'), t('sc.shiftPull')],
    [t('key.dblclick'), t('sc.dblRestore')],
    ['Alt', t('sc.alt')],
    [t('key.ctrlClick'), t('sc.addSelection')],
    [both('magnet', 'link'), t('sc.magnetLink')],
    [keyOf('mute'), t('sc.mute')],
    [keyOf('transition'), t('sc.transition')],
    [t('key.delete'), t('sc.delete')],
    ['Ctrl + C / V / D', t('sc.clipboard')],
    [both('undo', 'redo'), t('sc.undo')],
    [t('key.escape'), t('sc.escape')],
  ]],
  [t('sc.view'), [
    [`F11 / Alt + ${t('key.enter')}`, t('sc.videoFull')],
    [t('sc.resizeVideoKey'), t('sc.resizeVideo')],
    [t('key.ctrlWheel'), t('sc.zoomTimeline')],
    ['+ / −', t('sc.zoom')],
    [keyOf('fit'), t('lib.showAll')],
  ]],
  [t('sc.clips'), [
    ['Ctrl + K', t('palette.title')],
    ['Ctrl + I', t('info.title')],
    [keyOf('rename'), t('actions.nameTitle')],
    [keyOf('tags'), t('lib.tags')],
    [keyOf('category'), t('sc.category')],
    [t('key.ctrlClick'), t('sc.several')],
    [t('sc.tagClickKey'), t('sc.tagClick')],
    [t('sc.dragClipKey'), t('sc.dragClip')],
    [t('sc.dragTagKey'), t('sc.dragTag')],
    [keyOf('favorite'), t('sc.favorite')],
    [t('key.delete'), t('sc.trash')],
    ['Ctrl + F', t('lib.find')],
    [keyOf('overwrite'), t('sc.overwrite')],
    [keyOf('export'), t('export.title')],
    [keyOf('discord'), t('sc.discord')],
  ]],
];
