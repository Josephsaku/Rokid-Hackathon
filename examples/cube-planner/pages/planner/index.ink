<script def>
{
  "navigationBarTitleText": "Cube Planner"
}
</script>

<script setup>
import { COLORS, DEMO_SCRAMBLE, FACES, applyMoves, solveStickers, solvedStickers } from '../../lib/cube.js';
import { captureFace, drawFacePhoto } from '../../lib/scan.js';
import { cloudEnabled, createCubeVoice, recognizeCloudPhoto, useToolCallbacks } from '../../lib/cloud.js';
import { createCubeTools } from '../../lib/cube-tools.js';
import { watchVoiceCommands } from '../../lib/voice-commands.js';
import wx from 'wx';

const faceNames = { U: '上面', R: '右面', F: '前面', D: '底面', L: '左面', B: '后面' };
const faceGuides = {
  U: '从上方看，前面在视野下边。',
  R: '从右侧看，上面朝上。',
  F: '正对前面，上面朝上。',
  D: '从下方看，前面在视野上边。',
  L: '从左侧看，上面朝上。',
  B: '从后方看，上面朝上。',
};
const colors = FACES.map((face) => ({ face, label: COLORS[face] }));
const modes = cloudEnabled ? ['manual', 'demo', 'scan', 'voice'] : ['manual', 'demo', 'scan'];
const voiceStageNames = {
  AUDIO: '音频输出',
  BACKEND: '电脑后端',
  MICROPHONE: '麦克风',
  CONFIGURATION: '媒体配置',
  WHIP_SIGNALING: '声网 WHIP 信令',
  WHIP_ICE: '声网媒体通道',
  TRANSCRIPTS: '语音转写',
  AGENT: '声网智能体',
};
const stickerPositions = ['左上', '右上', '左下', '右下'];

function cycle(selected, direction, count) {
  return (selected + direction + count) % count;
}

export default {
  data: {
    screen: 'home',
    mode: 'manual',
    focus: 0,
    faceNumber: 1,
    faceTitle: '',
    faceGuide: '',
    cells: [],
    nextLabel: '',
    scanLabel: '',
    scanBusy: false,
    scanPhotoState: 'none',
    scanColors: '',
    scanSource: '',
    voiceAvailable: cloudEnabled,
    voiceMode: false,
    voiceStatus: '',
    photoWidth: 320,
    photoHeight: 140,
    activeCell: 1,
    colors,
    error: '',
    phase: '',
    stepNumber: 0,
    stepTotal: 0,
    symbol: '',
    turnFace: '',
    turnDirection: '',
    prevStepLabel: '',
    nextStepLabel: '',
    result: '',
  },

  onShow() {
    this.pageVisible = true;
    this.scheduleFacePhoto();
  },

  onHide() {
    this.pageVisible = false;
    this.cancelFacePhotoFrame();
  },

  onUnload() {
    this.pageVisible = false;
    this.cancelFacePhotoFrame();
    this.capture?.abort();
    this.capture = null;
    this.facePhoto = null;
    void this.stopCubeVoice();
  },

  onKeyUp(event) {
    const { screen } = this.data;
    if (event.code === 'Enter') {
      event.preventDefault();
      this.confirm();
      return;
    }
    if (event.code !== 'ArrowUp' && event.code !== 'ArrowDown') return;
    event.preventDefault();
    const direction = event.code === 'ArrowDown' ? 1 : -1;
    if (screen === 'steps') {
      this.advanceStep(direction);
      return;
    }
    const controlCounts = {
      home: modes.length,
      grip: 2,
      entry: this.data.mode === 'scan' ? 7 : 6,
      color: 7,
      scan: this.data.scanPhotoState === 'ready' ? 3 : 2,
    };
    const count = controlCounts[screen];
    if (count) this.setData({ focus: cycle(this.data.focus, direction, count) });
  },

  confirm() {
    const { screen, focus } = this.data;
    if (screen === 'home') this.openGrip(modes[focus]);
    if (screen === 'grip') {
      if (focus === 0) this.goHome();
      else this.confirmGrip();
    }
    if (screen === 'entry') {
      if (focus < 4) this.openColor(focus);
      else if (focus === 4) this.previousFace();
      else if (focus === 5) this.nextFace();
      else this.retakeFace();
    }
    if (screen === 'scan') {
      if (focus === 0) this.enterFaceManually();
      else if (focus === 1) void this.takeFacePhoto();
      else this.reviewFacePhoto();
    }
    if (screen === 'color') {
      if (focus === colors.length) this.cancelColor();
      else this.chooseColor(focus);
    }
    if (screen === 'steps') this.advanceStep(1);
    if (screen === 'done') this.goHome();
  },

  tapManual() {
    this.openGrip('manual');
  },

  tapDemo() {
    this.openGrip('demo');
  },

  tapScan() {
    this.openGrip('scan');
  },

  tapVoice() {
    this.openGrip('voice');
  },

  goHome() {
    void this.stopCubeVoice();
    this.setData({ screen: 'home', focus: 0, voiceMode: false, voiceStatus: '' });
  },

  openGrip(mode) {
    this.stickers = Array(24).fill('');
    const voiceMode = mode === 'voice';
    this.setData({ screen: 'grip', mode: voiceMode ? 'scan' : mode, voiceMode, focus: 1, error: '' });
  },

  confirmGrip() {
    if (this.data.mode === 'scan') {
      this.openScan(1);
      if (this.data.voiceMode) void this.startCubeVoice();
      return;
    }
    if (this.data.mode === 'manual') {
      this.showFace(1, 0);
      return;
    }
    this.stickers = applyMoves(solvedStickers(), DEMO_SCRAMBLE);
    this.startSteps('测试打乱', DEMO_SCRAMBLE);
  },

  faceDetails(faceNumber) {
    const face = FACES[faceNumber - 1];
    return {
      faceNumber,
      faceTitle: faceNames[face] + ' · ' + face,
      faceGuide: faceGuides[face],
    };
  },

  showFace(faceNumber, focus, error = '') {
    const offset = (faceNumber - 1) * 4;
    const stickers = this.stickers.slice(offset, offset + 4);
    this.setData({
      screen: 'entry',
      ...this.faceDetails(faceNumber),
      focus,
      cells: stickers.map((sticker) => COLORS[sticker] || '—'),
      scanLabel: stickers.some(Boolean) ? '重拍本面' : '拍照',
      nextLabel: faceNumber === FACES.length ? '求解' : '下一面',
      error,
    });
  },

  previousFace() {
    const { faceNumber } = this.data;
    if (faceNumber === 1) this.setData({ screen: 'grip', focus: 1 });
    else this.showFace(faceNumber - 1, 4);
  },

  nextFace() {
    const { faceNumber } = this.data;
    const offset = (faceNumber - 1) * 4;
    const empty = this.stickers.slice(offset, offset + 4).indexOf('');
    if (empty >= 0) {
      this.showFace(faceNumber, empty, '请录完本面的 4 格。');
      return;
    }
    if (faceNumber === FACES.length) this.solveEntry();
    else if (this.data.mode === 'scan') this.openScan(faceNumber + 1);
    else this.showFace(faceNumber + 1, 0);
  },

  openScan(faceNumber) {
    this.facePhoto = null;
    this.setData({
      screen: 'scan',
      ...this.faceDetails(faceNumber),
      scanPhotoState: 'none',
      scanBusy: false,
      scanColors: '',
      scanSource: '',
      photoHeight: this.data.voiceMode ? 126 : 140,
      focus: 1,
      error: '',
    });
  },

  retakeFace() {
    this.openScan(this.data.faceNumber);
  },

  enterFaceManually() {
    this.capture?.abort();
    this.capture = null;
    this.facePhoto = null;
    this.showFace(this.data.faceNumber, 0);
  },

  scheduleFacePhoto(attempts = 6) {
    if (this.data.screen !== 'scan' || !this.facePhoto || this.photoFrame != null) return;
    this.photoFrame = requestAnimationFrame(() => {
      this.photoFrame = null;
      if (this.data.screen !== 'scan' || !this.facePhoto) return;
      const context = wx.createCanvasContext('cube-face-photo');
      if (context) {
        drawFacePhoto(context, this.facePhoto, this.data.photoWidth, this.data.photoHeight);
      } else if (attempts > 1) {
        this.scheduleFacePhoto(attempts - 1);
      }
    });
  },

  cancelFacePhotoFrame() {
    if (this.photoFrame != null) cancelAnimationFrame(this.photoFrame);
    this.photoFrame = null;
  },

  reviewFacePhoto() {
    if (this.capture || !this.facePhoto?.stickers) return;
    const { faceNumber } = this.data;
    const { stickers } = this.facePhoto;
    const firstUncertain = stickers.indexOf('');
    this.stickers.splice((faceNumber - 1) * 4, 4, ...stickers);
    this.facePhoto = null;
    if (firstUncertain < 0) this.showFace(faceNumber, 5);
    else this.showFace(faceNumber, firstUncertain, '请补填空白格，再核对整面。');
  },

  async takeFacePhoto({ systemPreview = true } = {}) {
    if (this.capture) return;
    // The system camera can cover the page while the wearer is framing a shot.
    // Keep this request alive across that temporary hide.
    const request = new AbortController();
    this.capture = request;
    this.setData({ scanBusy: true, error: '' });
    try {
      const useCloud = this.data.voiceMode;
      const photo = await captureFace(wx, () => this.capture === request, {
        systemPreview,
        imageSize: useCloud ? 512 : 256,
      });
      if (this.capture !== request) return;
      let scanSource = '';
      if (useCloud) {
        try {
          const stickers = await recognizeCloudPhoto(photo.canvas, request.signal);
          if (this.capture !== request) return;
          if (stickers.some(Boolean)) {
            photo.stickers = stickers;
            photo.areas = [];
            scanSource = 'LLM 识色';
          } else {
            scanSource = 'LLM 未判定，已用本地取色';
          }
        } catch {
          if (this.capture !== request) return;
          scanSource = '云端识色未完成，已用本地取色';
        }
      }
      this.facePhoto = photo;
      const ready = Boolean(photo.stickers);
      const scanColors = ready
        ? photo.stickers.map((sticker, index) => stickerPositions[index] + ' ' + (COLORS[sticker] || '待填')).join(' · ')
        : '';
      const recognitionError = photo.uniformWithoutEdges
        ? '只采到同色区域。请让四格及魔方边缘入镜。'
        : '取色框里没读到稳定的颜色。请检查取景或反光。';
      this.setData({
        scanPhotoState: ready ? 'ready' : 'unclear',
        scanBusy: false,
        scanColors,
        scanSource,
        focus: ready ? 2 : 1,
        error: ready ? '' : recognitionError,
      });
      this.scheduleFacePhoto();
    } catch (error) {
      if (this.capture === request) this.setData({ scanBusy: false, error: error.message });
    } finally {
      if (this.capture === request) this.capture = null;
    }
  },

  async startCubeVoice() {
    if (this.voice) return;
    this.setData({ voiceStatus: '语音连接中…' });
    let voice;
    try {
      voice = createCubeVoice(createCubeTools(this));
      this.voice = voice;
      this.voiceChanged = () => {
        if (this.voice !== voice || voice.getState().lifecycle !== 'running') return;
        const state = voice.getToolState();
        const voiceStatus = state === 'connected' ? '对准这一面，说「拍照」' : '语音工具连接中…';
        this.setData({ voiceStatus });
      };
      voice.addEventListener('toolstatechange', this.voiceChanged);
      await voice.start();
      if (this.voice !== voice) return;
      if (useToolCallbacks) this.voiceChanged();
      else {
        this.stopVoiceCommands = watchVoiceCommands(voice, (command) => {
          if (!this.pageVisible || this.voice !== voice) return;
          if (command === 'photo') this.takeVoicePhoto();
          if (command === 'confirm') this.confirmVoiceFace();
          if (command === 'next') this.voiceStep(1);
          if (command === 'previous') this.voiceStep(-1);
        }, (ready) => {
          if (this.voice === voice) this.setData({ voiceStatus: ready ? '对准这一面，说「拍照」' : '正在重连语音口令…' });
        });
      }
    } catch (error) {
      if (this.voice === voice || (!voice && this.data.voiceMode)) {
        void this.stopCubeVoice();
        const stage = voiceStageNames[error?.stage];
        const outcome = error?.code === 'TIMEOUT' ? '连接超时' : '连接失败';
        this.setData({ voiceStatus: (stage || '语音') + outcome + '，仍可点「打开相机」。' });
      }
    }
  },

  async stopCubeVoice() {
    const voice = this.voice;
    if (!voice) return;
    this.voice = null;
    this.stopVoiceCommands?.();
    this.stopVoiceCommands = null;
    voice.removeEventListener('toolstatechange', this.voiceChanged);
    this.voiceChanged = null;
    await voice.stop().catch(() => {});
  },

  cubeState() {
    const { screen, faceNumber, faceTitle, cells, stepNumber, stepTotal, symbol, turnFace, turnDirection, error, result } = this.data;
    if (screen === 'steps') return { status: 'steps', stepNumber, stepTotal, symbol, turnFace, turnDirection };
    if (screen === 'done') return { status: 'done', result };
    if (screen === 'entry') return { status: 'review', faceNumber, faceTitle, colors: cells, error };
    if (screen !== 'scan') return { status: screen };
    if (this.capture) return { status: 'capturing', faceNumber, faceTitle };
    const colors = this.facePhoto?.stickers?.map((sticker) => COLORS[sticker] || '待填');
    if (colors) return { status: 'review', faceNumber, faceTitle, colors };
    return { status: 'waiting', faceNumber, faceTitle, error };
  },

  takeVoicePhoto() {
    if (!this.data.voiceMode || !this.pageVisible || this.capture) return this.cubeState();
    if (this.data.screen === 'entry') this.openScan(this.data.faceNumber);
    if (this.data.screen === 'scan') void this.takeFacePhoto({ systemPreview: false });
    return this.cubeState();
  },

  confirmVoiceFace() {
    if (!this.data.voiceMode || this.capture) return this.cubeState();
    if (this.data.screen === 'scan') this.reviewFacePhoto();
    if (this.data.screen === 'entry') this.nextFace();
    return this.cubeState();
  },

  voiceStep(direction) {
    if (this.data.voiceMode && this.data.screen === 'steps' &&
        (direction === 1 || this.data.stepNumber > 1)) this.advanceStep(direction);
    return this.cubeState();
  },

  tapCell(event) {
    this.openColor(Number(event.currentTarget.dataset.index));
  },

  openColor(index) {
    this.editIndex = (this.data.faceNumber - 1) * 4 + index;
    const existing = FACES.indexOf(this.stickers[this.editIndex]);
    this.setData({ screen: 'color', activeCell: index + 1, focus: Math.max(0, existing) });
  },

  cancelColor() {
    this.showFace(this.data.faceNumber, this.data.activeCell - 1);
  },

  tapColor(event) {
    this.chooseColor(Number(event.currentTarget.dataset.index));
  },

  chooseColor(index) {
    this.stickers[this.editIndex] = FACES[index];
    const { faceNumber, activeCell } = this.data;
    this.showFace(faceNumber, activeCell === 4 ? 5 : activeCell);
  },

  solveEntry() {
    try {
      const steps = solveStickers(this.stickers);
      if (steps.length) this.startSteps('还原步骤', steps);
      else this.showDone('录入的状态已还原');
    } catch (error) {
      this.setData({ error: error.message });
    }
  },

  startSteps(phase, sequence) {
    this.sequence = sequence;
    this.showStep(1, phase);
  },

  showStep(number, phase = this.data.phase) {
    const symbol = this.sequence[number - 1];
    const direction = { "'": '↺ 逆时针转 90°', '2': '转 180°', '': '↻ 顺时针转 90°' };
    const preparing = phase === '测试打乱';
    const returningToEntry = !preparing && this.data.mode !== 'demo';
    let prevStepLabel = '';
    if (number > 1) prevStepLabel = '上一步';
    else if (returningToEntry) prevStepLabel = '返回录入';
    else if (preparing) prevStepLabel = '返回握法';
    let nextStepLabel = '下一步';
    if (number === this.sequence.length) nextStepLabel = preparing ? '开始还原' : '走完步骤';
    this.setData({
      screen: 'steps',
      phase,
      stepNumber: number,
      stepTotal: this.sequence.length,
      symbol,
      turnFace: '正对' + faceNames[symbol[0]],
      turnDirection: direction[symbol.slice(1)],
      prevStepLabel,
      nextStepLabel,
    });
  },

  advanceStep(direction) {
    const { phase, mode, stepNumber, stepTotal } = this.data;
    const next = stepNumber + direction;
    if (next >= 1 && next <= stepTotal) {
      this.showStep(next);
    } else if (next < 1) {
      if (phase === '测试打乱') this.setData({ screen: 'grip', focus: 1 });
      else if (mode !== 'demo') this.showFace(FACES.length, 5);
    } else if (phase === '测试打乱') {
      this.solveEntry();
    } else {
      this.showDone('还原步骤已走完');
    }
  },

  previousStep() {
    this.advanceStep(-1);
  },

  nextStep() {
    this.advanceStep(1);
  },

  showDone(result) {
    this.setData({ screen: 'done', result });
  },
};
</script>

<page>
  <view class="screen">
    <view class="topbar">
      <text class="brand">Cube Planner</text>
      <text class="caption">二阶魔方</text>
    </view>

    <view ink:if="{{screen === 'home'}}" class="body {{voiceAvailable ? 'voice-options' : ''}}">
      <text class="title">选择开始方式</text>
      <view class="option {{focus === 0 ? 'selected' : ''}}" bindtap="tapManual">
        <text class="label">录入我的魔方</text>
        <text class="caption">填写六面颜色并求解</text>
      </view>
      <view class="option {{focus === 1 ? 'selected' : ''}}" bindtap="tapDemo">
        <text class="label">测试打乱</text>
        <text class="caption">跟着示例走一遍打乱和还原</text>
      </view>
      <view class="option {{focus === 2 ? 'selected' : ''}}" bindtap="tapScan">
        <text class="label">拍照识别</text>
        <text class="caption">用眼镜逐面拍摄并复核颜色</text>
      </view>
      <view ink:if="{{voiceAvailable}}" class="option {{focus === 3 ? 'selected' : ''}}" bindtap="tapVoice">
        <text class="label">语音拍照</text>
        <text class="caption">说「拍照」，由 LLM 识别四格颜色</text>
      </view>
    </view>

    <view ink:elif="{{screen === 'grip'}}" class="body">
      <text class="title">固定握法</text>
      <text ink:if="{{mode === 'demo'}}" class="copy">跟练时，从已还原的魔方开始。</text>
      <text class="copy">找黄、橙、蓝角块，放到左下后方。</text>
      <text class="copy">黄朝下，橙朝左，蓝朝后。</text>
      <text class="caption">接下来的上、前、右都以这次握法为准。</text>
      <view class="actions">
        <view class="control {{focus === 0 ? 'selected' : ''}}" bindtap="goHome"><text>返回</text></view>
        <view class="control {{focus === 1 ? 'selected' : ''}}" bindtap="confirmGrip"><text>继续</text></view>
      </view>
    </view>

    <view ink:elif="{{screen === 'scan'}}" class="body scan-body">
      <view class="row">
        <text class="title">拍摄{{faceTitle}}</text>
        <text class="counter">{{faceNumber}} / 6 面</text>
      </view>
      <text class="copy">{{faceGuide}}</text>
      <text ink:if="{{voiceMode && scanPhotoState === 'none'}}" class="caption">{{voiceStatus}}</text>
      <canvas ink:if="{{scanPhotoState !== 'none'}}" id="cube-face-photo" class="scan-photo"
        width="{{photoWidth}}" height="{{photoHeight}}"
        style="width: {{photoWidth}}px; height: {{photoHeight}}px;"></canvas>
      <text ink:if="{{error}}" class="error">! {{error}}</text>
      <text ink:if="{{scanSource}}" class="caption">{{scanSource}}</text>
      <text ink:if="{{scanColors}}" class="caption">{{scanColors}}</text>
      <text ink:elif="{{scanPhotoState !== 'none' && !scanSource}}" class="caption">照片上的四个框应各落在一格内。</text>
      <text ink:elif="{{!error}}" class="caption">在相机预览里让这一面正对镜头，四格放在画面中央。</text>
      <view class="actions">
        <view class="control {{focus === 0 ? 'selected' : ''}}" bindtap="enterFaceManually"><text>本面手填</text></view>
        <view class="control {{focus === 1 ? 'selected' : ''}}" bindtap="takeFacePhoto">
          <text>{{scanBusy ? '相机处理中…' : (scanPhotoState === 'none' ? '打开相机' : '重拍')}}</text>
        </view>
        <view ink:if="{{scanPhotoState === 'ready'}}" class="control {{focus === 2 ? 'selected' : ''}}" bindtap="reviewFacePhoto">
          <text>复核颜色</text>
        </view>
      </view>
    </view>

    <view ink:elif="{{screen === 'entry'}}" class="body">
      <view class="row">
        <text class="title">{{faceTitle}}</text>
        <text class="counter">{{faceNumber}} / 6 面</text>
      </view>
      <text class="copy">{{faceGuide}}</text>
      <view class="stickers">
        <view ink:for="{{cells}}" ink:key="index" data-index="{{index}}" bindtap="tapCell"
          class="sticker {{focus === index ? 'selected' : ''}}">
          <text>{{item}}</text>
        </view>
      </view>
      <text ink:if="{{error}}" class="error">! {{error}}</text>
      <view class="actions">
        <view class="control {{focus === 4 ? 'selected' : ''}}" bindtap="previousFace">
          <text>{{faceNumber === 1 ? '握法' : '上一面'}}</text>
        </view>
        <view class="control {{focus === 5 ? 'selected' : ''}}" bindtap="nextFace"><text>{{nextLabel}}</text></view>
        <view ink:if="{{mode === 'scan'}}" class="control {{focus === 6 ? 'selected' : ''}}" bindtap="retakeFace">
          <text>{{scanLabel}}</text>
        </view>
      </view>
    </view>

    <view ink:elif="{{screen === 'color'}}" class="body">
      <text class="title">{{faceTitle}} · 第 {{activeCell}} 格</text>
      <view class="palette">
        <view ink:for="{{colors}}" ink:key="face" data-index="{{index}}" bindtap="tapColor"
          class="control {{focus === index ? 'selected' : ''}}">
          <text>{{item.label}}</text>
        </view>
      </view>
      <view class="control {{focus === 6 ? 'selected' : ''}}" bindtap="cancelColor"><text>取消</text></view>
    </view>

    <view ink:elif="{{screen === 'steps'}}" class="body">
      <view class="row">
        <text class="title">{{phase}}</text>
        <text class="counter">{{stepNumber}} / {{stepTotal}}</text>
      </view>
      <view class="move">
        <text class="symbol">{{symbol}}</text>
        <text class="copy">{{turnFace}}，{{turnDirection}}</text>
      </view>
      <view class="actions">
        <view ink:if="{{prevStepLabel}}" class="control" bindtap="previousStep"><text>{{prevStepLabel}}</text></view>
        <view class="control selected" bindtap="nextStep"><text>{{nextStepLabel}}</text></view>
      </view>
    </view>

    <view ink:elif="{{screen === 'done'}}" class="body">
      <text class="title">✓ {{result}}</text>
      <text class="copy">请检查实体魔方每一面是否同色。</text>
      <view class="control selected" bindtap="goHome"><text>返回首页</text></view>
    </view>

    <view class="footer">
      <text ink:if="{{screen === 'steps'}}" class="caption">后滑回看 · 前滑或单击继续</text>
      <text ink:elif="{{screen === 'done'}}" class="caption">单击确认</text>
      <text ink:else class="caption">滑动选择 · 单击确认</text>
    </view>
  </view>
</page>

<style>
.screen {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 12px 24px;
  display: flex;
  flex-direction: column;
  color: #40ff5e;
  background-color: #000000;
}
.topbar, .row, .actions {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.topbar {
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(64, 255, 94, 0.24);
}
.body {
  display: flex;
  flex-direction: column;
  flex-grow: 1;
  justify-content: center;
  gap: 8px;
}
.brand, .label, .copy {
  font-size: 16px;
  font-weight: 500;
}
.copy, .caption {
  color: rgba(64, 255, 94, 0.78);
}
.caption, .counter {
  font-size: 13px;
}
.counter {
  font-family: monospace;
}
.title {
  font-size: 22px;
  font-weight: 500;
}
.option, .control, .sticker {
  box-sizing: border-box;
  border: 1px solid rgba(64, 255, 94, 0.48);
  border-radius: 4px;
}
.option {
  display: flex;
  flex-direction: column;
  justify-content: center;
  height: 58px;
  gap: 4px;
  padding: 0 12px;
}
.voice-options .option {
  height: 53px;
}
.control, .sticker {
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
}
.actions .control {
  flex: 1;
}
.stickers, .palette {
  display: grid;
  gap: 6px;
}
.stickers {
  width: 152px;
  grid-template-columns: 1fr 1fr;
  align-self: center;
}
.palette {
  grid-template-columns: 1fr 1fr 1fr;
}
.selected {
  border: 2px solid #40ff5e;
  background-color: rgba(64, 255, 94, 0.12);
}
.error {
  font-size: 14px;
  padding-left: 6px;
  border-left: 2px solid #40ff5e;
}
.move {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 8px 0 12px;
}
.symbol {
  font-family: monospace;
  font-size: 56px;
  line-height: 1.12;
}
.scan-body {
  gap: 5px;
}
.scan-photo {
  flex-shrink: 0;
  align-self: center;
}
.footer {
  text-align: center;
  padding-top: 8px;
  border-top: 1px solid rgba(64, 255, 94, 0.24);
}
</style>
