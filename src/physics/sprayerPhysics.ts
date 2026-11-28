import type { NozzleState, SprayerControls, SprayerMetrics } from '../types/simulation';

export const P0_KPA = 101.3; // Standard atmospheric pressure (kPa)
export const MAX_PRESSURE_KPA = 285.0; // Realistic hand-pump safety cap (~2.8 atm)
export const INITIAL_WATER_FRACTION = 0.65; // 65% water (within 60–70% spec)
export const MIN_WATER_FRACTION = 0.015; // Residual bottom film below filter
export const BOTTLE_CAPACITY_ML = 1000; // 1 L lab sprayer
export const AIR_INJECT_PER_STROKE = 0.095; // Normalized air amount added per full downstroke

export interface SprayerPhysicsState {
  waterFraction: number; // 0..1 (initial 0.65)
  airAmount: number; // Normalized moles n so p = P0 * (n / V_air), initial = 1 - 0.65 = 0.35
  pumpPosition: number; // 0 (bottom) .. 1 (top)
  prevPumpPosition: number;
  pumpVelocity: number;
  singleStrokeQueue: number; // >0 means automated single stroke in progress
  singleStrokePhase: number; // 0..1 animation phase of one up-and-down pump cycle
  autoPumpPhase: number;
  pumpCount: number;
  lastInjectIntensity: number; // 0..1 recent downstroke air injection burst (for bubbles/audio)
  isDraggingPump: boolean;
  valveHeld3D: boolean;
  valveHeldUI: boolean;
  waterRippleEnergy: number;
}

export function createInitialSprayerState(): SprayerPhysicsState {
  const airVol = 1 - INITIAL_WATER_FRACTION;
  return {
    waterFraction: INITIAL_WATER_FRACTION,
    airAmount: airVol, // Initially p_gas = P0 * (airVol / airVol) = 101.3 kPa
    pumpPosition: 0,
    prevPumpPosition: 0,
    pumpVelocity: 0,
    singleStrokeQueue: 0,
    singleStrokePhase: 0,
    autoPumpPhase: 0,
    pumpCount: 0,
    lastInjectIntensity: 0,
    isDraggingPump: false,
    valveHeld3D: false,
    valveHeldUI: false,
    waterRippleEnergy: 0,
  };
}

export function resetSprayerState(state: SprayerPhysicsState): void {
  const fresh = createInitialSprayerState();
  Object.assign(state, fresh);
}

export function triggerSinglePumpStroke(state: SprayerPhysicsState): void {
  if (state.singleStrokeQueue < 2) {
    state.singleStrokeQueue += 1;
  }
}

export function stepSprayerPhysics(
  state: SprayerPhysicsState,
  controls: SprayerControls,
  dtRaw: number
): SprayerMetrics {
  const dt = Math.min(Math.max(dtRaw, 0.001), 0.05);
  state.prevPumpPosition = state.pumpPosition;
  state.lastInjectIntensity = Math.max(0, state.lastInjectIntensity - dt * 3.2);
  state.waterRippleEnergy = Math.max(0, state.waterRippleEnergy - dt * 1.8);

  // 1. Advance Pump Position (Manual 3D drag takes priority over automated strokes)
  if (!state.isDraggingPump) {
    if (controls.autoPump) {
      // Smooth continuous up-and-down pumping (~1.25 strokes/sec)
      state.autoPumpPhase = (state.autoPumpPhase + dt * 1.25) % 1;
      const targetPos = 0.5 - 0.5 * Math.cos(state.autoPumpPhase * Math.PI * 2);
      state.pumpPosition = targetPos;
    } else if (state.singleStrokeQueue > 0) {
      // One crisp up-and-down stroke (~0.72 seconds total)
      state.singleStrokePhase += dt * 1.4;
      if (state.singleStrokePhase >= 1) {
        state.singleStrokePhase = 0;
        state.singleStrokeQueue = Math.max(0, state.singleStrokeQueue - 1);
        state.pumpPosition = 0;
      } else {
        state.pumpPosition = 0.5 - 0.5 * Math.cos(state.singleStrokePhase * Math.PI * 2);
      }
    } else if (state.pumpPosition > 0.001) {
      // Gentle return settle if released very close to rest, otherwise stay where dragged
      // Keep manual drag position intact unless automated
    }
  }

  const dpump = state.pumpPosition - state.prevPumpPosition;
  state.pumpVelocity = dpump / dt;

  // 2. Downstroke Air Compression & Injection into Bottle Chamber
  const airVolumeFrac = Math.max(0.12, 1 - state.waterFraction);
  let pGasKpa = P0_KPA * (state.airAmount / airVolumeFrac);

  if (dpump < -0.0005) {
    // Moving downward compresses air inside cylinder and pushes it past bottom check valve
    const strokeFraction = -dpump;
    const maxAirAmount = (MAX_PRESSURE_KPA / P0_KPA) * airVolumeFrac;

    if (state.airAmount < maxAirAmount) {
      // Slight compression resistance near max pressure
      const efficiency = Math.max(0.25, 1 - (pGasKpa - P0_KPA) / (MAX_PRESSURE_KPA * 1.15));
      const addedAir = strokeFraction * AIR_INJECT_PER_STROKE * (0.75 + 0.45 * efficiency);
      state.airAmount = Math.min(maxAirAmount, state.airAmount + addedAir);
      state.lastInjectIntensity = Math.min(1, state.lastInjectIntensity + strokeFraction * 3.8);
      state.waterRippleEnergy = Math.min(1, state.waterRippleEnergy + strokeFraction * 2.5);
    }

    // Count completed downstroke when crossing near bottom (0.15)
    if (state.prevPumpPosition >= 0.18 && state.pumpPosition < 0.18) {
      state.pumpCount += 1;
    }
  }

  // Recompute internal pressure after pumping
  pGasKpa = P0_KPA * (state.airAmount / airVolumeFrac);
  let deltaPKpa = Math.max(0, pGasKpa - P0_KPA);

  // 3. Valve & Water Spraying Mechanics (Bernoulli + Boyle's Law expansion)
  const valveOpen = controls.valveLockedOpen || state.valveHeldUI || state.valveHeld3D;
  let nozzleState: NozzleState = 'closed';
  let sprayIntensity = 0;

  if (valveOpen) {
    const hasWater = state.waterFraction > MIN_WATER_FRACTION;
    const hasPressure = deltaPKpa > 1.2;

    if (hasWater && hasPressure) {
      nozzleState = 'spraying';
      // Bernoulli velocity ~ sqrt(deltaP)
      const normDeltaP = Math.min(1, deltaPKpa / (MAX_PRESSURE_KPA - P0_KPA));
      sprayIntensity = Math.min(1, Math.pow(normDeltaP, 0.58) * 1.05);

      // Volume outflow proportional to sqrt(deltaP): ~4.8% bottle volume per second at high pressure
      const outflowRate = 0.052 * Math.sqrt(normDeltaP);
      const waterLost = Math.min(state.waterFraction - MIN_WATER_FRACTION, outflowRate * dt);
      state.waterFraction = Math.max(MIN_WATER_FRACTION, state.waterFraction - waterLost);
      state.waterRippleEnergy = Math.min(1, state.waterRippleEnergy + sprayIntensity * dt * 1.5);

      // As water exits, air volume increases -> Boyle's Law causes pGasKpa to drop naturally!
      const newAirVol = Math.max(0.12, 1 - state.waterFraction);
      pGasKpa = P0_KPA * (state.airAmount / newAirVol);
      deltaPKpa = Math.max(0, pGasKpa - P0_KPA);
    } else if (!hasWater && hasPressure) {
      // Bottle out of water, remaining compressed air hisses out rapidly through dip tube & nozzle
      nozzleState = 'empty_air';
      const normDeltaP = Math.min(1, deltaPKpa / (MAX_PRESSURE_KPA - P0_KPA));
      sprayIntensity = normDeltaP * 0.35;
      const airVolNow = Math.max(0.12, 1 - state.waterFraction);
      const eqAirAmount = airVolNow; // n at p0
      state.airAmount = Math.max(
        eqAirAmount,
        state.airAmount - (state.airAmount - eqAirAmount) * Math.min(1, dt * 1.8)
      );
      pGasKpa = P0_KPA * (state.airAmount / airVolNow);
      deltaPKpa = Math.max(0, pGasKpa - P0_KPA);
    } else if (!hasWater) {
      nozzleState = 'empty';
      sprayIntensity = 0;
    } else {
      // Water is present, valve is open, but p_gas <= p0!
      nozzleState = 'no_pressure';
      sprayIntensity = 0;
    }
  } else {
    nozzleState = 'closed';
    sprayIntensity = 0;
  }

  // Recompute display figures cleanly
  const finalAirVol = Math.max(0.12, 1 - state.waterFraction);
  const waterPercent = Math.max(
    0,
    Math.round(((state.waterFraction - MIN_WATER_FRACTION) / (1 - MIN_WATER_FRACTION)) * 100)
  );
  const waterVolumeMl = Math.round(
    Math.max(0, (state.waterFraction - MIN_WATER_FRACTION) / (1 - MIN_WATER_FRACTION)) *
      BOTTLE_CAPACITY_ML
  );
  const airVolumeMl = BOTTLE_CAPACITY_ML - waterVolumeMl;
  const sprayRangeCm = nozzleState === 'spraying' ? Math.round(12 + sprayIntensity * 58) : 0;

  let nozzleStateLabel = 'Đang đóng kín';
  if (nozzleState === 'spraying') {
    nozzleStateLabel =
      sprayIntensity > 0.62
        ? 'Đang phun mạnh'
        : sprayIntensity > 0.28
          ? 'Đang phun trung bình'
          : 'Tia nước đang yếu dần';
  } else if (nozzleState === 'no_pressure') {
    nozzleStateLabel = 'Mở van · Không phun (chưa đủ áp suất)';
  } else if (nozzleState === 'empty_air') {
    nozzleStateLabel = 'Hết nước · Đang xả khí nén';
  } else if (nozzleState === 'empty') {
    nozzleStateLabel = 'Hết nước trong bình';
  }

  // Contextual real-time scientific explanation (concise, directly tied to current user action)
  let statusExplanation = '';
  const isPumpingNow = state.lastInjectIntensity > 0.12 || Math.abs(state.pumpVelocity) > 0.35;

  if (nozzleState === 'no_pressure') {
    statusExplanation =
      'Áp suất khí trong bình bằng áp suất khí quyển (p_khí = p₀). Không có chênh lệch áp suất để đẩy nước lên — hãy bơm thêm khí!';
  } else if (nozzleState === 'empty' || nozzleState === 'empty_air') {
    statusExplanation =
      'Nước trong bình đã cạn dưới đầu lọc. Nhấn "Châm đầy nước & Xả áp" để bắt đầu lại thí nghiệm.';
  } else if (nozzleState === 'spraying') {
    if (sprayIntensity > 0.55) {
      statusExplanation =
        'p_khí > p₀ ép mạnh xuống mặt nước, đẩy nước dâng qua Ống nước và phun mạnh qua Vòi phun. Mực nước hạ làm thể tích khoang khí tăng nên p_khí đang giảm dần.';
    } else {
      statusExplanation =
        'Mực nước giảm làm khoang khí giãn rộng, áp suất p_khí tiến gần p₀ nên tia nước yếu dần. Hãy bơm thêm khí để duy trì tia phun mạnh!';
    }
  } else if (isPumpingNow) {
    if (pGasKpa >= MAX_PRESSURE_KPA - 4) {
      statusExplanation =
        'Khoang khí đã đạt áp suất nén tối đa an toàn. Hãy nhấn giữ Van (cò bóp) để quan sát nước phun ra mạnh mẽ!';
    } else {
      statusExplanation =
        'Pit-tông đi xuống nén không khí qua van đáy xi lanh vào bình, làm tăng mật độ khí và áp suất p_khí ép xuống mặt thoáng của nước.';
    }
  } else if (deltaPKpa > 12) {
    statusExplanation = `Không khí trong bình đang bị nén ở áp suất ${pGasKpa.toFixed(1)} kPa (> p₀), tạo áp lực ép xuống mặt nước. Nhấn giữ cò hoặc nút "Mở van phun" để phun nước.`;
  } else {
    statusExplanation =
      'Bình ở trạng thái cân bằng (p_khí = p₀ = 101,3 kPa). Kéo/ấn Tay bơm vàng trên bình hoặc bấm "Bơm khí" để nén không khí vào bình.';
  }

  return {
    p0Kpa: P0_KPA,
    pGasKpa,
    deltaPKpa,
    waterPercent,
    waterVolumeMl,
    airVolumeMl,
    pumpPosition: state.pumpPosition,
    valveOpen,
    nozzleState,
    nozzleStateLabel,
    sprayIntensity,
    sprayRangeCm,
    pumpCount: state.pumpCount,
    isLowPressureWarning: nozzleState === 'no_pressure',
    statusExplanation,
  };
}
