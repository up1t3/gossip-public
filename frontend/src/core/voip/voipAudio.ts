// E:\Boltalka\frontend\src\core\voip\voipAudio.ts

/**
 * Класс для управления звуковыми сигналами VoIP (гудки вызова и рингтон)
 * с использованием Web Audio API. Не требует внешних медиафайлов.
 */
class VoIPAudioService {
  private ringbackCtx: AudioContext | null = null;
  private ringbackInterval: any = null;
  private currentRingbackOsc: OscillatorNode | null = null;

  private ringtoneCtx: AudioContext | null = null;
  private ringtoneInterval: any = null;
  private activeRingtoneTimers: any[] = [];

  /**
   * Запускает проигрывание гудков вызова (ringback tone) у вызывающего абонента.
   * Стандартный европейский сигнал: частота 425 Гц, 1 сек звук, 3 сек тишина.
   */
  public startRingback() {
    if (this.ringbackInterval) return;

    console.log("[VoIPAudio] Запуск гудков вызова...");
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      this.ringbackCtx = new AudioContextClass();
    } catch (e) {
      console.error("[VoIPAudio] Ошибка инициализации AudioContext для гудков:", e);
      return;
    }

    const playTone = () => {
      if (!this.ringbackCtx || !this.ringbackInterval) return;
      
      // Разблокировка контекста при необходимости
      if (this.ringbackCtx.state === 'suspended') {
        this.ringbackCtx.resume().catch(() => {});
      }

      try {
        const ctx = this.ringbackCtx;
        if (ctx.state === 'closed') return;
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(425, ctx.currentTime);

        // Плавное нарастание и затухание громкости
        gainNode.gain.setValueAtTime(0, ctx.currentTime);
        gainNode.gain.linearRampToValueAtTime(0.12, ctx.currentTime + 0.05);
        gainNode.gain.setValueAtTime(0.12, ctx.currentTime + 0.95);
        gainNode.gain.linearRampToValueAtTime(0, ctx.currentTime + 1.0);

        osc.connect(gainNode);
        gainNode.connect(ctx.destination);

        this.currentRingbackOsc = osc;
        osc.start();
        osc.stop(ctx.currentTime + 1.0);
      } catch (err) {
        console.warn("[VoIPAudio] Ошибка воспроизведения гудка:", err);
      }
    };

    // Первый гудок сразу
    playTone();
    // Повторение каждые 4 секунды (1 сек гудок + 3 сек тишина)
    this.ringbackInterval = setInterval(playTone, 4000);
  }

  /**
   * Останавливает гудки вызова.
   */
  public stopRingback() {
    if (this.ringbackInterval) {
      console.log("[VoIPAudio] Остановка гудков вызова.");
      clearInterval(this.ringbackInterval);
      this.ringbackInterval = null;
    }

    if (this.currentRingbackOsc) {
      try {
        this.currentRingbackOsc.stop();
      } catch (e) {}
      this.currentRingbackOsc = null;
    }

    if (this.ringbackCtx) {
      this.ringbackCtx.close().catch(() => {});
      this.ringbackCtx = null;
    }
  }

  /**
   * Запускает проигрывание рингтона (звонка) у вызываемого абонента.
   * Генерирует приятную мелодию на базе мажорного септаккорда C-Major 7th.
   */
  public startRingtone() {
    if (this.ringtoneInterval) return;

    console.log("[VoIPAudio] Запуск рингтона входящего вызова...");
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      this.ringtoneCtx = new AudioContextClass();
    } catch (e) {
      console.error("[VoIPAudio] Ошибка инициализации AudioContext для рингтона:", e);
      return;
    }

    // Частоты нот: C5 (523.25), E5 (659.25), G5 (783.99), B5 (987.77)
    const melody = [523.25, 659.25, 783.99, 987.77, 783.99, 659.25];
    const noteDuration = 0.15; // 150мс на ноту

    const playMelodyCycle = () => {
      if (!this.ringtoneCtx || !this.ringtoneInterval) return;

      if (this.ringtoneCtx.state === 'suspended') {
        this.ringtoneCtx.resume().catch(() => {});
      }

      const ctx = this.ringtoneCtx;
      if (ctx.state === 'closed') return;
      
      // Играем последовательность нот
      melody.forEach((freq, index) => {
        const timer = setTimeout(() => {
          if (!this.ringtoneCtx || ctx.state === 'closed' || !this.ringtoneInterval) return;
          
          try {
            const osc = ctx.createOscillator();
            const gainNode = ctx.createGain();

            osc.type = 'triangle'; // Более мягкий звук, чем sine
            osc.frequency.setValueAtTime(freq, ctx.currentTime);

            // Плавная огибающая звука (Attack-Decay)
            gainNode.gain.setValueAtTime(0, ctx.currentTime);
            gainNode.gain.linearRampToValueAtTime(0.15, ctx.currentTime + 0.02);
            gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + noteDuration - 0.02);

            osc.connect(gainNode);
            gainNode.connect(ctx.destination);

            osc.start();
            osc.stop(ctx.currentTime + noteDuration);
          } catch (err) {
            // Игнорируем ошибки, если контекст закрылся в процессе
          }
        }, index * noteDuration * 1000);

        this.activeRingtoneTimers.push(timer);
      });
    };

    // Воспроизводим цикл мелодии каждые 3 секунды (мелодия длится ~0.9 сек + пауза)
    playMelodyCycle();
    this.ringtoneInterval = setInterval(playMelodyCycle, 3000);
  }

  /**
   * Останавливает рингтон входящего вызова.
   */
  public stopRingtone() {
    if (this.ringtoneInterval) {
      console.log("[VoIPAudio] Остановка рингтона.");
      clearInterval(this.ringtoneInterval);
      this.ringtoneInterval = null;
    }

    this.activeRingtoneTimers.forEach(timer => clearTimeout(timer));
    this.activeRingtoneTimers = [];

    if (this.ringtoneCtx) {
      this.ringtoneCtx.close().catch(() => {});
      this.ringtoneCtx = null;
    }
  }

  /**
   * Принудительно глушит все аудио сигналы вызова.
   */
  public stopAll() {
    this.stopRingback();
    this.stopRingtone();
  }

  private lastIncomingSoundAt = 0;
  private sharedIcqCtx: AudioContext | null = null;
  private decodedIcqBuffer: AudioBuffer | null = null;
  private isUnlockListenerBound = false;

  /**
   * Подлинный архивный сэмпл классического ICQ 98a / 2000b «Uh-Oh!» (Mirabilis Msg.wav, 1996 г., 0.45 сек, 44.1 kHz).
   */
  private static readonly ICQ_1996_UH_OH_MP3_BASE64 =
    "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";

  constructor() {
    this.bindAudioUnlockListener();
  }

  private bindAudioUnlockListener() {
    if (typeof window === 'undefined' || this.isUnlockListenerBound) return;
    this.isUnlockListenerBound = true;
    const unlock = () => {
      try {
        this.ensureDecodedIcqBuffer();
        if (this.sharedIcqCtx && this.sharedIcqCtx.state === 'suspended') {
          this.sharedIcqCtx.resume().catch(() => {});
        }
      } catch {}
    };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true, passive: true });
  }

  private ensureDecodedIcqBuffer(): Promise<AudioBuffer | null> {
    if (this.decodedIcqBuffer) return Promise.resolve(this.decodedIcqBuffer);
    if (typeof window === 'undefined') return Promise.resolve(null);
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return Promise.resolve(null);
      if (!this.sharedIcqCtx || this.sharedIcqCtx.state === 'closed') {
        this.sharedIcqCtx = new AudioContextClass();
      }
      const binaryStr = atob(VoIPAudioService.ICQ_1996_UH_OH_MP3_BASE64);
      const len = binaryStr.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      return new Promise((resolve) => {
        this.sharedIcqCtx!.decodeAudioData(
          bytes.buffer.slice(0),
          (buffer) => {
            this.decodedIcqBuffer = buffer;
            resolve(buffer);
          },
          () => resolve(null)
        );
      });
    } catch {
      return Promise.resolve(null);
    }
  }

  public getSoundProfile(): 'icq' | 'crystal' | 'off' {
    try {
      const saved = localStorage.getItem('gossip_sound_profile');
      if (saved === 'off') return 'off';
    } catch {}
    return 'icq';
  }

  public setSoundProfile(profile: 'icq' | 'crystal' | 'off'): void {
    try {
      localStorage.setItem('gossip_sound_profile', profile === 'off' ? 'off' : 'icq');
    } catch {}
  }

  /**
   * Проигрывает оригинальный архивный звук классического ICQ 1996 г. «Uh-Oh!» (Msg.wav, Mirabilis).
   * Автоматически учитывает статус «Не беспокоить» (DND), если не передан forcePreview = true.
   */
  public playIncomingMessageSound(forcePreview = false) {
    if (typeof window === 'undefined') return;
    const profile = this.getSoundProfile();
    if (profile === 'off') return;

    // Если у пользователя включен статус «Не беспокоить» (dnd) — звук не играем
    if (!forcePreview) {
      try {
        const myStatus = localStorage.getItem('gossip_my_status_mode');
        if (myStatus === 'dnd') return;
      } catch {}
    }

    const now = Date.now();
    if (!forcePreview && now - this.lastIncomingSoundAt < 350) return;
    this.lastIncomingSoundAt = now;

    const dataUrl = `data:audio/mpeg;base64,${VoIPAudioService.ICQ_1996_UH_OH_MP3_BASE64}`;
    try {
      const audio = new Audio(dataUrl);
      audio.volume = 0.95;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          this.playOriginalIcqViaWebAudio();
        });
      }
    } catch {
      this.playOriginalIcqViaWebAudio();
    }
  }

  private playOriginalIcqViaWebAudio() {
    this.ensureDecodedIcqBuffer().then((buffer) => {
      if (!buffer || !this.sharedIcqCtx) return;
      try {
        if (this.sharedIcqCtx.state === 'suspended') {
          this.sharedIcqCtx.resume().catch(() => {});
        }
        const source = this.sharedIcqCtx.createBufferSource();
        const gain = this.sharedIcqCtx.createGain();
        source.buffer = buffer;
        gain.gain.value = 0.95;
        source.connect(gain);
        gain.connect(this.sharedIcqCtx.destination);
        source.start(0);
      } catch {}
    });
  }

  /**
   * Совместимость со старыми вызовами: синтетические щелчки отключены, используется только оригинальный сэмпл ICQ 1996.
   */
  public playOutgoingDeliveredTick() {
    // Используем исключительно оригинальный архивный звук ICQ 1996 (Msg.wav) при доставке сообщений.
  }
}

export const voipAudio = new VoIPAudioService();
