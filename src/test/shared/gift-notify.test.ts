import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  catalogGiftIds,
  diamondBandsOverlap,
  defaultGiftChimeDiamondBand,
  enableAllGiftSpeakIds,
  enableGiftSpeakIdsWithCustomSounds,
  enableIncomingGiftSpeak,
  ensureGiftChimeDiamondBands,
  findGiftChimeDiamondBand,
  DEFAULT_GIFT_CHIME_VOLUME,
  giftChimeVolumeForId,
  giftChimeVolumeToGain,
  MAX_GIFT_CHIME_GAIN,
  MAX_GIFT_CHIME_VOLUME,
  normalizeCommentNotifyMode,
  normalizeGiftChimeDestinations,
  normalizeGiftChimeDiamondBands,
  normalizeGiftChimeMatchMode,
  normalizeGiftChimeVolume,
  normalizeGiftChimeVolumeById,
  normalizeGiftNotifyMode,
  normalizeGiftSpeakById,
  pruneGiftChimeVolumeById,
  resolveGiftChimeBandSound,
  resolveGiftChimePlayback,
  resolveGiftChimeSound,
  resolveGiftChimeVolume,
  shouldAcceptGiftChime,
  shouldPlayGiftChime,
  shouldSpeakGiftById,
  validateGiftChimeDiamondBands,
  wasGiftChimeDiamondMatchMode,
} from '../../shared/gift-notify';
import { DEFAULT_GIFT_SOUND_REF } from '../../shared/sound-ref';

test('一覧に無かったギフトだけチェックをオンにする', () => {
  assert.deepEqual(
    enableIncomingGiftSpeak({
      alreadyListed: false,
      keptInCatalog: true,
      giftId: '99',
      speakByGiftId: { '1': true },
    }),
    { '1': true, '99': true },
  );
  assert.equal(
    enableIncomingGiftSpeak({
      alreadyListed: true,
      keptInCatalog: true,
      giftId: '1',
      speakByGiftId: {},
    }),
    null,
  );
  assert.equal(
    enableIncomingGiftSpeak({
      alreadyListed: false,
      keptInCatalog: false,
      giftId: '99',
      speakByGiftId: {},
    }),
    null,
  );
});

test('同じギフトの直後だけ捨て、別ギフトは鳴らす', () => {
  assert.equal(
    shouldAcceptGiftChime({
      now: 500,
      previousAt: 400,
      previousKey: '1\na\n1',
      key: '1\na\n1',
    }),
    false,
  );
  assert.equal(
    shouldAcceptGiftChime({
      now: 500,
      previousAt: 400,
      previousKey: '1\na\n1',
      key: '2\na\n1',
    }),
    true,
  );
  assert.equal(
    shouldAcceptGiftChime({
      now: 800,
      previousAt: 400,
      previousKey: '1\na\n1',
      key: '1\na\n1',
    }),
    true,
  );
});

test('通知モードは speak / chime 以外を speak に戻す', () => {
  assert.equal(normalizeGiftNotifyMode('chime'), 'chime');
  assert.equal(normalizeGiftNotifyMode('speak'), 'speak');
  assert.equal(normalizeGiftNotifyMode(''), 'speak');
  assert.equal(normalizeGiftNotifyMode(null), 'speak');
});

test('コメント通知モードは speak / sound（旧 chime も sound）', () => {
  assert.equal(normalizeCommentNotifyMode('sound'), 'sound');
  assert.equal(normalizeCommentNotifyMode('chime'), 'sound');
  assert.equal(normalizeCommentNotifyMode('speak'), 'speak');
  assert.equal(normalizeCommentNotifyMode(''), 'speak');
  assert.equal(normalizeCommentNotifyMode(null), 'speak');
});

test('旧分け方の読み取りは gift / diamond、保存後は gift 扱い', () => {
  assert.equal(normalizeGiftChimeMatchMode('diamond'), 'diamond');
  assert.equal(normalizeGiftChimeMatchMode('gift'), 'gift');
  assert.equal(normalizeGiftChimeMatchMode(''), 'gift');
  assert.equal(wasGiftChimeDiamondMatchMode('diamond'), true);
  assert.equal(wasGiftChimeDiamondMatchMode('gift'), false);
});

test('空のダイヤ帯は初期帯を1本入れる', () => {
  assert.deepEqual(ensureGiftChimeDiamondBands([]), [defaultGiftChimeDiamondBand()]);
  assert.deepEqual(ensureGiftChimeDiamondBands(null), [defaultGiftChimeDiamondBand()]);
  const kept = ensureGiftChimeDiamondBands([{ minDiamonds: 10, maxDiamonds: 20, volume: 80 }]);
  assert.equal(kept.length, 1);
  assert.equal(kept[0]?.minDiamonds, 10);
});

test('空帯の初期化は共通の音と音量を引き継ぐ', () => {
  const common = { kind: 'file' as const, fileName: 'common.wav' };
  assert.deepEqual(
    ensureGiftChimeDiamondBands([], { sound: common, volume: 150 }),
    [
      {
        minDiamonds: 1,
        maxDiamonds: null,
        sound: common,
        volume: 150,
      },
    ],
  );
});

test('旧ダイヤ数モード移行はカタログのギフトを全部オンにする', () => {
  assert.deepEqual(
    enableAllGiftSpeakIds({ '1': true }, catalogGiftIds([
      { id: '1', name: 'バラ' },
      { id: '2', name: '宇宙' },
      { id: '', name: '無視' },
    ])),
    { '1': true, '2': true },
  );
});

test('個別ファイル音があるギフトは有効にする', () => {
  assert.deepEqual(
    enableGiftSpeakIdsWithCustomSounds(
      { '1': true },
      {
        '1': { kind: 'file', fileName: 'a.wav' },
        '2': { kind: 'file', fileName: 'b.wav' },
        '3': { kind: 'template', id: 'gift' },
      },
    ),
    { '1': true, '2': true },
  );
});

test('サウンドのときは鳴らし先をアプリだけにする', () => {
  assert.deepEqual(
    normalizeGiftChimeDestinations({
      mode: 'chime',
      playApp: false,
      playOverlay: false,
    }),
    { playApp: true, playOverlay: false },
  );
  assert.deepEqual(
    normalizeGiftChimeDestinations({
      mode: 'chime',
      playApp: false,
      playOverlay: true,
    }),
    { playApp: true, playOverlay: false },
  );
  assert.deepEqual(
    normalizeGiftChimeDestinations({
      mode: 'speak',
      playApp: false,
      playOverlay: false,
    }),
    { playApp: false, playOverlay: false },
  );
});

test('種別 ON のときだけサウンド対象', () => {
  assert.equal(shouldSpeakGiftById('1', { '1': false }), false);
  assert.equal(shouldSpeakGiftById('1', { '1': true }), true);
  assert.equal(shouldSpeakGiftById('1', {}), false);
  assert.equal(shouldSpeakGiftById('', { '1': true }), false);
  assert.equal(shouldSpeakGiftById('2', { '1': true }), false);
});

test('壊れた種別マップは ON だけ残す', () => {
  assert.deepEqual(normalizeGiftSpeakById({ '1': true, '2': false, bad: 'x', '': true }), {
    '1': true,
  });
  assert.deepEqual(normalizeGiftSpeakById(null), {});
});

test('サウンドは鳴らし先だけ見る', () => {
  assert.deepEqual(
    shouldPlayGiftChime({
      playApp: true,
      playOverlay: false,
    }),
    { playApp: true, playOverlay: false },
  );
  assert.deepEqual(
    shouldPlayGiftChime({
      playApp: false,
      playOverlay: true,
    }),
    { playApp: false, playOverlay: true },
  );
});

test('個別音が無ければ統一音、無ければテンプレ', () => {
  const file = { kind: 'file' as const, fileName: 'a.wav' };
  assert.deepEqual(
    resolveGiftChimeSound('9', { '9': file }, DEFAULT_GIFT_SOUND_REF),
    file,
  );
  assert.deepEqual(
    resolveGiftChimeSound('8', { '9': file }, DEFAULT_GIFT_SOUND_REF),
    DEFAULT_GIFT_SOUND_REF,
  );
  assert.deepEqual(resolveGiftChimeSound('8', undefined, undefined), DEFAULT_GIFT_SOUND_REF);
});

test('再生解決はチェック→個別→帯→共通の順', () => {
  const file = { kind: 'file' as const, fileName: 'gift.wav' };
  const bandFile = { kind: 'file' as const, fileName: 'band.wav' };
  const common = { kind: 'file' as const, fileName: 'common.wav' };
  const bands = normalizeGiftChimeDiamondBands([
    { minDiamonds: 1, maxDiamonds: 10, sound: bandFile, volume: 40 },
  ]);

  assert.equal(
    resolveGiftChimePlayback({
      giftId: '9',
      diamondCount: 5,
      speakByGiftId: {},
      bands,
      commonSound: common,
      commonVolume: 90,
    }),
    null,
  );

  assert.deepEqual(
    resolveGiftChimePlayback({
      giftId: '9',
      diamondCount: 5,
      speakByGiftId: { '9': true },
      byGiftIdSound: { '9': file },
      byGiftIdVolume: { '9': 25 },
      bands,
      commonSound: common,
      commonVolume: 90,
    }),
    { sound: file, volume: 25 },
  );

  assert.deepEqual(
    resolveGiftChimePlayback({
      giftId: '9',
      diamondCount: 5,
      speakByGiftId: { '9': true },
      bands,
      commonSound: common,
      commonVolume: 90,
    }),
    { sound: bandFile, volume: 40 },
  );

  assert.deepEqual(
    resolveGiftChimePlayback({
      giftId: '9',
      diamondCount: 99,
      speakByGiftId: { '9': true },
      bands,
      commonSound: common,
      commonVolume: 90,
    }),
    { sound: common, volume: 90 },
  );

  assert.deepEqual(
    resolveGiftChimePlayback({
      giftId: '9',
      diamondCount: 5,
      speakByGiftId: {},
      bands,
      commonSound: common,
      commonVolume: 90,
      requireEnabled: false,
    }),
    { sound: bandFile, volume: 40 },
  );

  // 配信側 ID がずれても、名前＋ダイヤでカタログ ID の個別音を拾う
  assert.deepEqual(
    resolveGiftChimePlayback({
      giftId: '99999',
      giftName: 'ニャオ',
      diamondCount: 1,
      catalog: [
        { id: '7501', name: 'ニャオ', sourceName: 'Meow', diamondCount: 1 },
      ],
      speakByGiftId: { '7501': true },
      byGiftIdSound: { '7501': file },
      byGiftIdVolume: { '7501': 25 },
      bands,
      commonSound: common,
      commonVolume: 90,
    }),
    { sound: file, volume: 25 },
  );

  // 有効なギフトから、別ギフト（オフ）の個別音は拾わない
  assert.deepEqual(
    resolveGiftChimePlayback({
      giftId: '9',
      giftName: 'ニャオ',
      diamondCount: 1,
      catalog: [
        { id: '9', name: 'ニャオ', diamondCount: 1 },
        { id: '7501', name: 'ニャオ', sourceName: 'Meow', diamondCount: 1 },
      ],
      speakByGiftId: { '9': true },
      byGiftIdSound: { '7501': file },
      bands,
      commonSound: common,
      commonVolume: 90,
    }),
    { sound: bandFile, volume: 40 },
  );
});

test('ダイヤ帯は空行を捨て、下限なしは1、上限なしは null', () => {
  assert.deepEqual(
    normalizeGiftChimeDiamondBands([
      { minDiamonds: '', maxDiamonds: '' },
      { minDiamonds: '', maxDiamonds: 10 },
      { minDiamonds: 100, maxDiamonds: '' },
      { minDiamonds: 11, maxDiamonds: 99 },
    ]),
    [
      {
        minDiamonds: 1,
        maxDiamonds: 10,
        sound: DEFAULT_GIFT_SOUND_REF,
        volume: 100,
      },
      {
        minDiamonds: 11,
        maxDiamonds: 99,
        sound: DEFAULT_GIFT_SOUND_REF,
        volume: 100,
      },
      {
        minDiamonds: 100,
        maxDiamonds: null,
        sound: DEFAULT_GIFT_SOUND_REF,
        volume: 100,
      },
    ],
  );
});

test('ダイヤ帯の正規化は逆転・重複を捨てる', () => {
  assert.deepEqual(
    normalizeGiftChimeDiamondBands([
      { minDiamonds: 20, maxDiamonds: 10 },
      { minDiamonds: 1, maxDiamonds: 10 },
      { minDiamonds: 5, maxDiamonds: 15 },
      { minDiamonds: 20, maxDiamonds: null },
    ]),
    [
      {
        minDiamonds: 1,
        maxDiamonds: 10,
        sound: DEFAULT_GIFT_SOUND_REF,
        volume: 100,
      },
      {
        minDiamonds: 20,
        maxDiamonds: null,
        sound: DEFAULT_GIFT_SOUND_REF,
        volume: 100,
      },
    ],
  );
});

test('ダイヤ帯の音量を 0〜200 に丸める', () => {
  assert.equal(
    normalizeGiftChimeDiamondBands([{ minDiamonds: 1, maxDiamonds: 10, volume: 150 }])[0]
      ?.volume,
    150,
  );
  assert.equal(
    normalizeGiftChimeDiamondBands([{ minDiamonds: 1, maxDiamonds: 10, volume: 999 }])[0]
      ?.volume,
    MAX_GIFT_CHIME_VOLUME,
  );
});

test('ダイヤ帯の重複と逆転を弾く', () => {
  assert.equal(
    validateGiftChimeDiamondBands([
      { minDiamonds: 1, maxDiamonds: 10, sound: DEFAULT_GIFT_SOUND_REF, volume: 100 },
      { minDiamonds: 10, maxDiamonds: 20, sound: DEFAULT_GIFT_SOUND_REF, volume: 100 },
    ]).ok,
    false,
  );
  assert.equal(
    validateGiftChimeDiamondBands([
      { minDiamonds: 1, maxDiamonds: 10, sound: DEFAULT_GIFT_SOUND_REF, volume: 100 },
      { minDiamonds: 11, maxDiamonds: null, sound: DEFAULT_GIFT_SOUND_REF, volume: 100 },
    ]).ok,
    true,
  );
  assert.deepEqual(
    validateGiftChimeDiamondBands([
      { minDiamonds: 20, maxDiamonds: 10, sound: DEFAULT_GIFT_SOUND_REF, volume: 100 },
    ]),
    { ok: false, issue: 'inverted' },
  );
  assert.equal(
    diamondBandsOverlap(
      { minDiamonds: 1, maxDiamonds: 10, sound: DEFAULT_GIFT_SOUND_REF, volume: 100 },
      { minDiamonds: 11, maxDiamonds: 20, sound: DEFAULT_GIFT_SOUND_REF, volume: 100 },
    ),
    false,
  );
});

test('ダイヤ帯の一致は両端を含む', () => {
  const bands = normalizeGiftChimeDiamondBands([
    { minDiamonds: 1, maxDiamonds: 10 },
    { minDiamonds: 11, maxDiamonds: 100 },
  ]);
  assert.equal(findGiftChimeDiamondBand(10, bands)?.minDiamonds, 1);
  assert.equal(findGiftChimeDiamondBand(11, bands)?.minDiamonds, 11);
  assert.equal(findGiftChimeDiamondBand(50, bands)?.minDiamonds, 11);
  assert.equal(findGiftChimeDiamondBand(0, bands), null);
  assert.equal(findGiftChimeDiamondBand(101, bands), null);
});

test('帯の音がテンプレなら内蔵チャリン、ファイルなら帯の音', () => {
  const file = { kind: 'file' as const, fileName: 'band.wav' };
  assert.deepEqual(
    resolveGiftChimeBandSound({
      minDiamonds: 1,
      maxDiamonds: null,
      sound: DEFAULT_GIFT_SOUND_REF,
      volume: 100,
    }),
    DEFAULT_GIFT_SOUND_REF,
  );
  assert.deepEqual(
    resolveGiftChimeBandSound({
      minDiamonds: 1,
      maxDiamonds: null,
      sound: file,
      volume: 100,
    }),
    file,
  );
  assert.equal(resolveGiftChimeBandSound(null), null);
});

test('ギフト別音量は 0〜200 に丸める', () => {
  assert.equal(normalizeGiftChimeVolume(55.6), 56);
  assert.equal(normalizeGiftChimeVolume(-1), 0);
  assert.equal(normalizeGiftChimeVolume(200), 200);
  assert.equal(normalizeGiftChimeVolume(999), MAX_GIFT_CHIME_VOLUME);
  assert.equal(normalizeGiftChimeVolume(''), DEFAULT_GIFT_CHIME_VOLUME);
  assert.deepEqual(normalizeGiftChimeVolumeById({ rose: 40, '': 10, bad: 'x' }), {
    rose: 40,
    bad: DEFAULT_GIFT_CHIME_VOLUME,
  });
  assert.equal(giftChimeVolumeForId('rose', { rose: 25 }), 25);
  assert.equal(giftChimeVolumeForId('other', { rose: 25 }), DEFAULT_GIFT_CHIME_VOLUME);
  assert.equal(giftChimeVolumeToGain(50), 0.5);
  assert.equal(giftChimeVolumeToGain(MAX_GIFT_CHIME_VOLUME), MAX_GIFT_CHIME_GAIN);
});

test('テンプレ音は共通音量、個別ファイル音だけギフト別音量', () => {
  const bySound = {
    rose: { kind: 'file' as const, fileName: 'rose.wav' },
    heart: { kind: 'template' as const, id: 'default' as const },
  };
  const byVolume = { rose: 40, heart: 10, leftover: 20 };
  assert.equal(
    resolveGiftChimeVolume({
      giftId: 'rose',
      byGiftIdSound: bySound,
      byGiftIdVolume: byVolume,
      commonVolume: 180,
    }),
    40,
  );
  assert.equal(
    resolveGiftChimeVolume({
      giftId: 'heart',
      byGiftIdSound: bySound,
      byGiftIdVolume: byVolume,
      commonVolume: 180,
    }),
    180,
  );
  assert.equal(
    resolveGiftChimeVolume({
      giftId: 'other',
      byGiftIdSound: bySound,
      byGiftIdVolume: byVolume,
      commonVolume: 180,
    }),
    180,
  );
  assert.deepEqual(pruneGiftChimeVolumeById(byVolume, bySound), { rose: 40 });
});

test('画面の音量上限は共有の MAX_GIFT_CHIME_VOLUME と揃える', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'ui', 'js', 'list-editor.js'), 'utf8');
  assert.match(source, new RegExp(`const MAX_GIFT_CHIME_VOLUME = ${MAX_GIFT_CHIME_VOLUME};`));
});
