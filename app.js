/**
 * Barometric Altimeter Tool - Core Logic (app.js)
 * Implements standard and temperature-corrected calculations, multi-unit support,
 * IP-based location and weather API lookup, dynamic visual scale, and persistence.
 */

// --- Global Application State ---
const state = {
  mode: 'P2H', // 'P2H': Pressure to Altitude, 'H2P': Altitude to Pressure
  units: {
    pressure: 'hPa', // 'hPa', 'mmHg', 'inHg'
    altitude: 'm',   // 'm', 'ft'
    temp: 'C'        // 'C', 'F'
  },
  history: []
};

// --- Conversion Coefficients & Constants ---
const CONSTANTS = {
  // Pressure conversion rates (base unit hPa)
  hPa_to_mmHg: 0.750062,
  mmHg_to_hPa: 1.333224,
  hPa_to_inHg: 0.0295301,
  inHg_to_hPa: 33.86389,
  
  // Altitude conversion rates (base unit meters)
  m_to_ft: 3.28084,
  ft_to_m: 0.3048,
  
  // Visual Ruler Limits (in meters)
  rulerMin: -500,
  rulerMax: 5000
};

// --- Physical Formula Math ---
const PHYSICS = {
  /**
   * Calculates Altitude (meters) from measured Pressure (hPa) and Sea Level Pressure (hPa).
   * Formula: H = 44330.8 * (1 - (P/P0)^(1/5.255877))
   */
  pressureToAltitude(p, p0, tempC = null) {
    if (p <= 0 || p0 <= 0) return 0;
    
    // Standard ISA Altitude in meters
    const stdAltitude = 44330.8 * (1 - Math.pow(p / p0, 0.190263));
    
    // Apply temperature correction if temperature is supplied
    if (tempC !== null && !isNaN(tempC)) {
      return stdAltitude * ((tempC + 273.15) / 288.15);
    }
    return stdAltitude;
  },

  /**
   * Calculates Pressure (hPa) from target Altitude (meters) and Sea Level Pressure (hPa).
   * Inverse standard formula.
   */
  altitudeToPressure(h, p0, tempC = null) {
    if (p0 <= 0) return 0;
    
    let stdAltitude = h;
    
    // Revert temperature correction to get the standard altitude
    if (tempC !== null && !isNaN(tempC)) {
      stdAltitude = h * (288.15 / (tempC + 273.15));
    }
    
    // Ensure height does not exceed upper atmospheric model bounds
    if (stdAltitude >= 44330.8) return 0;
    
    // Standard atmospheric pressure calculation
    return p0 * Math.pow(1 - stdAltitude / 44330.8, 5.255877);
  }
};

// --- Helper Functions for Unit Conversions ---
const UnitsConverter = {
  // Convert pressure to hPa from current unit
  toHpa(value, unit) {
    if (unit === 'mmHg') return value * CONSTANTS.mmHg_to_hPa;
    if (unit === 'inHg') return value * CONSTANTS.inHg_to_hPa;
    return value; // already hPa
  },
  
  // Convert pressure from hPa to target unit
  fromHpa(value, unit) {
    if (unit === 'mmHg') return value * CONSTANTS.hPa_to_mmHg;
    if (unit === 'inHg') return value * CONSTANTS.hPa_to_inHg;
    return value; // already hPa
  },

  // Convert altitude to meters from current unit
  toMeters(value, unit) {
    if (unit === 'ft') return value * CONSTANTS.ft_to_m;
    return value; // already meters
  },

  // Convert altitude from meters to target unit
  fromMeters(value, unit) {
    if (unit === 'ft') return value * CONSTANTS.m_to_ft;
    return value; // already meters
  },

  // Convert temperature to Celsius
  toCelsius(value, unit) {
    if (unit === 'F') return (value - 32) / 1.8;
    return value; // already Celsius
  },

  // Convert temperature from Celsius to Fahrenheit
  fromCelsius(value, unit) {
    if (unit === 'F') return value * 1.8 + 32;
    return value; // already Celsius
  }
};

// --- DOM Elements Cache ---
const DOM = {
  modeP2H: null,
  modeH2P: null,
  inputPrimaryGroup: null,
  inputPrimaryLabel: null,
  inputPrimary: null,
  inputPrimaryUnit: null,
  inputRefLabel: null,
  inputRef: null,
  inputRefUnit: null,
  inputTemp: null,
  inputTempUnit: null,
  btnFetch: null,
  btnCalculate: null,
  btnReset: null,
  resultBox: null,
  resultLabel: null,
  resultValue: null,
  resultUnit: null,
  rulerPointer: null,
  rulerPointerLabel: null,
  historyTableBody: null,
  historyEmpty: null,
  btnClearHistory: null,
  networkBadge: null,
  networkStatusText: null,
  weatherDetailsCard: null,
  weatherDetailsInfo: null,
  // Unit Selectors
  unitPressureSelect: null,
  unitAltitudeSelect: null,
  unitTempSelect: null
};

// --- Initialize App ---
document.addEventListener('DOMContentLoaded', () => {
  cacheDOMElements();
  loadHistory();
  setupEventListeners();
  updateUIForMode();
  updateRuler(0); // Standard sea level default
});

function cacheDOMElements() {
  DOM.modeP2H = document.getElementById('mode-p2h');
  DOM.modeH2P = document.getElementById('mode-h2p');
  DOM.inputPrimaryLabel = document.getElementById('primary-input-label');
  DOM.inputPrimary = document.getElementById('primary-input');
  DOM.inputPrimaryUnit = document.getElementById('primary-input-unit');
  DOM.inputRefLabel = document.getElementById('ref-input-label');
  DOM.inputRef = document.getElementById('ref-input');
  DOM.inputRefUnit = document.getElementById('ref-input-unit');
  DOM.inputTemp = document.getElementById('temp-input');
  DOM.inputTempUnit = document.getElementById('temp-input-unit');
  DOM.btnFetch = document.getElementById('btn-fetch');
  DOM.btnCalculate = document.getElementById('btn-calculate');
  DOM.btnReset = document.getElementById('btn-reset');
  DOM.resultBox = document.getElementById('result-box');
  DOM.resultLabel = document.getElementById('result-label');
  DOM.resultValue = document.getElementById('result-value');
  DOM.resultUnit = document.getElementById('result-unit');
  DOM.rulerPointer = document.getElementById('ruler-pointer');
  DOM.rulerPointerLabel = document.getElementById('ruler-pointer-label');
  DOM.historyTableBody = document.getElementById('history-table-body');
  DOM.historyEmpty = document.getElementById('history-empty');
  DOM.btnClearHistory = document.getElementById('btn-clear-history');
  DOM.networkBadge = document.getElementById('network-badge');
  DOM.networkStatusText = document.getElementById('network-status-text');
  DOM.weatherDetailsCard = document.getElementById('weather-details-card');
  DOM.weatherDetailsInfo = document.getElementById('weather-details-info');
  
  DOM.unitPressureSelect = document.getElementById('unit-pressure');
  DOM.unitAltitudeSelect = document.getElementById('unit-altitude');
  DOM.unitTempSelect = document.getElementById('unit-temp');
}

function setupEventListeners() {
  // Mode Selection Switches
  DOM.modeP2H.addEventListener('click', () => {
    setMode('P2H');
  });
  DOM.modeH2P.addEventListener('click', () => {
    setMode('H2P');
  });

  // Calculate & Reset Actions
  DOM.btnCalculate.addEventListener('click', calculate);
  DOM.btnReset.addEventListener('click', resetFields);
  DOM.btnClearHistory.addEventListener('click', clearHistory);

  // Network Auto-Fetch Click
  DOM.btnFetch.addEventListener('click', fetchNetworkQNH);

  // Unit Changes Listeners
  DOM.unitPressureSelect.addEventListener('change', (e) => {
    handleUnitChange('pressure', e.target.value);
  });
  DOM.unitAltitudeSelect.addEventListener('change', (e) => {
    handleUnitChange('altitude', e.target.value);
  });
  DOM.unitTempSelect.addEventListener('change', (e) => {
    handleUnitChange('temp', e.target.value);
  });

  // Form input validation (prevent typing invalid characters)
  const numericInputs = [DOM.inputPrimary, DOM.inputRef, DOM.inputTemp];
  numericInputs.forEach(input => {
    input.addEventListener('input', (e) => {
      // Allow only numbers, decimals and minus signs
      e.target.value = e.target.value.replace(/[^-0-9.]/g, '');
      // Prevent multiple decimals
      const parts = e.target.value.split('.');
      if (parts.length > 2) {
        e.target.value = parts[0] + '.' + parts.slice(1).join('');
      }
      // Prevent multiple minus signs
      if (e.target.value.indexOf('-') > 0) {
        e.target.value = e.target.value.replace(/-/g, '');
      }
    });
  });
}

// --- Mode switching controller ---
function setMode(newMode) {
  if (state.mode === newMode) return;
  
  state.mode = newMode;
  if (newMode === 'P2H') {
    DOM.modeP2H.classList.add('active');
    DOM.modeH2P.classList.remove('active');
  } else {
    DOM.modeP2H.classList.remove('active');
    DOM.modeH2P.classList.add('active');
  }
  
  updateUIForMode();
}

function updateUIForMode() {
  const pUnit = state.units.pressure;
  const aUnit = state.units.altitude;
  const tUnit = state.units.temp;
  
  if (state.mode === 'P2H') {
    // Mode: Pressure -> Altitude
    DOM.inputPrimaryLabel.innerHTML = `<i data-lucide="gauge"></i> 当前大气压`;
    DOM.inputPrimary.placeholder = '例如: 1000';
    DOM.inputPrimaryUnit.textContent = pUnit;
    
    DOM.inputRefLabel.innerHTML = `<i data-lucide="navigation"></i> 海平面标准气压 (QNH)`;
    DOM.inputRefUnit.textContent = pUnit;
    
    // Set default value for reference if empty
    if (!DOM.inputRef.value) {
      DOM.inputRef.value = UnitsConverter.fromHpa(1013.25, pUnit).toFixed(2);
    }
    
    DOM.resultLabel.textContent = '计算得出海拔高度';
    DOM.resultUnit.textContent = aUnit;
    
    // Reset primary input value if switcher happens
    DOM.inputPrimary.value = '';
    DOM.resultValue.textContent = '0.00';
    DOM.resultBox.classList.remove('highlight');
    DOM.resultValue.classList.remove('glow');
  } else {
    // Mode: Altitude -> Pressure
    DOM.inputPrimaryLabel.innerHTML = `<i data-lucide="mountain"></i> 当前海拔高度`;
    DOM.inputPrimary.placeholder = '例如: 500';
    DOM.inputPrimaryUnit.textContent = aUnit;
    
    DOM.inputRefLabel.innerHTML = `<i data-lucide="navigation"></i> 海平面标准气压 (QNH)`;
    DOM.inputRefUnit.textContent = pUnit;
    
    if (!DOM.inputRef.value) {
      DOM.inputRef.value = UnitsConverter.fromHpa(1013.25, pUnit).toFixed(2);
    }
    
    DOM.resultLabel.textContent = '计算得出环境气压';
    DOM.resultUnit.textContent = pUnit;
    
    DOM.inputPrimary.value = '';
    DOM.resultValue.textContent = '0.00';
    DOM.resultBox.classList.remove('highlight');
    DOM.resultValue.classList.remove('glow');
  }
  
  DOM.inputTempUnit.textContent = `°${tUnit}`;
  
  // Re-trigger icon rendering for Lucide
  if (window.lucide) {
    window.lucide.createIcons();
  }
}

// --- Dynamic Unit Updates ---
function handleUnitChange(type, newUnit) {
  const oldUnit = state.units[type];
  if (oldUnit === newUnit) return;
  
  // Update state
  state.units[type] = newUnit;
  
  // Convert current input values if fields are filled
  if (type === 'pressure') {
    // Primary field is pressure in P2H mode
    if (state.mode === 'P2H' && DOM.inputPrimary.value) {
      const valHpa = UnitsConverter.toHpa(parseFloat(DOM.inputPrimary.value), oldUnit);
      DOM.inputPrimary.value = UnitsConverter.fromHpa(valHpa, newUnit).toFixed(2);
    }
    // Reference field is always pressure
    if (DOM.inputRef.value) {
      const valHpa = UnitsConverter.toHpa(parseFloat(DOM.inputRef.value), oldUnit);
      DOM.inputRef.value = UnitsConverter.fromHpa(valHpa, newUnit).toFixed(2);
    }
    // Result field is pressure in H2P mode
    if (state.mode === 'H2P' && DOM.resultValue.textContent !== '0.00') {
      const valHpa = UnitsConverter.toHpa(parseFloat(DOM.resultValue.textContent), oldUnit);
      DOM.resultValue.textContent = UnitsConverter.fromHpa(valHpa, newUnit).toFixed(2);
    }
  } else if (type === 'altitude') {
    // Primary field is altitude in H2P mode
    if (state.mode === 'H2P' && DOM.inputPrimary.value) {
      const valM = UnitsConverter.toMeters(parseFloat(DOM.inputPrimary.value), oldUnit);
      DOM.inputPrimary.value = UnitsConverter.fromMeters(valM, newUnit).toFixed(1);
    }
    // Result field is altitude in P2H mode
    if (state.mode === 'P2H' && DOM.resultValue.textContent !== '0.00') {
      const valM = UnitsConverter.toMeters(parseFloat(DOM.resultValue.textContent), oldUnit);
      DOM.resultValue.textContent = UnitsConverter.fromMeters(valM, newUnit).toFixed(2);
    }
  } else if (type === 'temp') {
    if (DOM.inputTemp.value) {
      const valC = UnitsConverter.toCelsius(parseFloat(DOM.inputTemp.value), oldUnit);
      DOM.inputTemp.value = UnitsConverter.fromCelsius(valC, newUnit).toFixed(1);
    }
  }
  
  updateUIForMode();
  
  // Refresh historical items displays if needed
  renderHistory();
}

// --- Main Calculation Flow ---
function calculate() {
  const primaryStr = DOM.inputPrimary.value.trim();
  const refStr = DOM.inputRef.value.trim();
  const tempStr = DOM.inputTemp.value.trim();
  
  if (!primaryStr || !refStr) {
    alert('请输入全部必要的气压或高度值。');
    return;
  }
  
  const primaryVal = parseFloat(primaryStr);
  const refVal = parseFloat(refStr);
  let tempVal = tempStr ? parseFloat(tempStr) : null;
  
  if (isNaN(primaryVal) || isNaN(refVal)) {
    alert('请输入有效的数值。');
    return;
  }
  
  // Retrieve units
  const pUnit = state.units.pressure;
  const aUnit = state.units.altitude;
  const tUnit = state.units.temp;
  
  let finalResult = 0;
  
  // Execute physical math operations
  if (state.mode === 'P2H') {
    // Inputs: primary (P in selected pressure unit), reference (P0 in selected pressure unit)
    const p_hpa = UnitsConverter.toHpa(primaryVal, pUnit);
    const p0_hpa = UnitsConverter.toHpa(refVal, pUnit);
    const temp_c = tempVal !== null ? UnitsConverter.toCelsius(tempVal, tUnit) : null;
    
    // Result: altitude (meters)
    const alt_m = PHYSICS.pressureToAltitude(p_hpa, p0_hpa, temp_c);
    
    // Display result converted to user unit
    finalResult = UnitsConverter.fromMeters(alt_m, aUnit);
    DOM.resultValue.textContent = finalResult.toFixed(2);
    
    // Animate visual altimeter gauge using meters
    updateRuler(alt_m);
  } else {
    // Inputs: primary (H in selected altitude unit), reference (P0 in selected pressure unit)
    const h_meters = UnitsConverter.toMeters(primaryVal, aUnit);
    const p0_hpa = UnitsConverter.toHpa(refVal, pUnit);
    const temp_c = tempVal !== null ? UnitsConverter.toCelsius(tempVal, tUnit) : null;
    
    // Result: pressure (hPa)
    const p_hpa = PHYSICS.altitudeToPressure(h_meters, p0_hpa, temp_c);
    
    // Display result converted to user unit
    finalResult = UnitsConverter.fromHpa(p_hpa, pUnit);
    DOM.resultValue.textContent = finalResult.toFixed(2);
    
    // Animate visual altimeter gauge using meters
    updateRuler(h_meters);
  }
  
  // Trigger nice glow effects
  DOM.resultBox.classList.add('highlight');
  DOM.resultValue.classList.add('glow');
  
  // Log item to calculation history
  addHistoryRecord(primaryVal, refVal, tempVal, finalResult);
}

// --- UI Reset Action ---
function resetFields() {
  DOM.inputPrimary.value = '';
  // Keep the reference pressure value at standard if resetting
  DOM.inputRef.value = UnitsConverter.fromHpa(1013.25, state.units.pressure).toFixed(2);
  DOM.inputTemp.value = '';
  DOM.resultValue.textContent = '0.00';
  DOM.resultBox.classList.remove('highlight');
  DOM.resultValue.classList.remove('glow');
  DOM.weatherDetailsCard.style.display = 'none';
  
  updateRuler(0);
}

// --- Live Vertical Altitude Ruler Controller ---
function updateRuler(heightMeters) {
  if (isNaN(heightMeters)) heightMeters = 0;
  
  const min = CONSTANTS.rulerMin;
  const max = CONSTANTS.rulerMax;
  const range = max - min;
  
  // Determine percentage coordinate mapping
  let percent = ((heightMeters - min) / range) * 100;
  
  // Keep pointer inside visible bounds
  percent = Math.max(0, Math.min(100, percent));
  
  // Set pointer bottom offset
  DOM.rulerPointer.style.bottom = `calc(${percent}% - 18px)`; // 18px is half-height offset of pointer bar
  
  // Form display string matching user units
  const formattedVal = UnitsConverter.fromMeters(heightMeters, state.units.altitude).toFixed(0);
  DOM.rulerPointerLabel.textContent = `${formattedVal} ${state.units.altitude}`;
}

// --- IP Geolocation & Open-Meteo API Fetch Module ---
async function fetchNetworkQNH() {
  // Update button to loading state
  DOM.btnFetch.classList.add('loading');
  DOM.btnFetch.disabled = true;
  DOM.btnFetch.innerHTML = `<i data-lucide="loader-2" class="spin"></i> 获取中...`;
  if (window.lucide) window.lucide.createIcons();
  
  DOM.networkBadge.className = 'network-badge loading';
  DOM.networkStatusText.textContent = '定位中...';
  
  let latitude, longitude, city, country_name;
  let geoSuccess = false;
  const errors = [];
  
  try {
    // 1. Geolocate client location coordinates with fallback mechanisms
    
    // Fallback 1: api.ip.sb/geoip (Excellent global support, does not block blank origin, highly available in China)
    if (!geoSuccess) {
      try {
        const response = await fetch('https://api.ip.sb/geoip');
        if (response.ok) {
          const data = await response.json();
          if (data && data.latitude !== undefined) {
            latitude = data.latitude;
            longitude = data.longitude;
            city = data.city;
            country_name = data.country;
            geoSuccess = true;
          } else {
            errors.push('api.ip.sb 返回了空坐标');
          }
        } else {
          errors.push(`api.ip.sb 状态码: ${response.status}`);
        }
      } catch (e) {
        errors.push(`api.ip.sb 连接失败: ${e.message}`);
      }
    }
    
    // Fallback 2: ipinfo.io/json (Extremely robust global API, does not block blank origin)
    if (!geoSuccess) {
      try {
        const response = await fetch('https://ipinfo.io/json');
        if (response.ok) {
          const data = await response.json();
          if (data && data.loc) {
            const coords = data.loc.split(',');
            latitude = parseFloat(coords[0]);
            longitude = parseFloat(coords[1]);
            city = data.city;
            country_name = data.country;
            geoSuccess = true;
          } else {
            errors.push('ipinfo.io 返回了空坐标');
          }
        } else {
          errors.push(`ipinfo.io 状态码: ${response.status}`);
        }
      } catch (e) {
        errors.push(`ipinfo.io 连接失败: ${e.message}`);
      }
    }
    
    // Fallback 3: ip-api.com (HTTP endpoint, works perfectly from file:// protocols, avoids blank origin blocks)
    if (!geoSuccess) {
      try {
        const response = await fetch('http://ip-api.com/json/');
        if (response.ok) {
          const data = await response.json();
          if (data && data.status === 'success') {
            latitude = data.lat;
            longitude = data.lon;
            city = data.city;
            country_name = data.country;
            geoSuccess = true;
          } else {
            errors.push(`ip-api.com: ${data?.message || '未知错误'}`);
          }
        } else {
          errors.push(`ip-api.com 状态码: ${response.status}`);
        }
      } catch (e) {
        errors.push(`ip-api.com 连接失败: ${e.message}`);
      }
    }
    
    // Fallback 4: Active Search Geocoding Prompt (If all automated IP-API fail, offer manual city search)
    if (!geoSuccess) {
      const searchCity = prompt("自动定位失败（由于您运行的是本地 HTML 文件，部分接口可能会受到浏览器安全限制）。\n\n您可以手动输入您所在的城市名称（支持中文或拼音，如 '北京' 或 'beijing'）来手动搜索并获取气压：");
      if (searchCity && searchCity.trim()) {
        DOM.networkStatusText.textContent = '搜寻城市中...';
        const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(searchCity.trim())}&count=1&language=zh`;
        const response = await fetch(geoUrl);
        if (response.ok) {
          const data = await response.json();
          if (data && data.results && data.results.length > 0) {
            const result = data.results[0];
            latitude = result.latitude;
            longitude = result.longitude;
            city = result.name;
            country_name = result.country || '';
            geoSuccess = true;
          } else {
            throw new Error(`未找到名为 "${searchCity}" 的城市，请检查拼写。`);
          }
        } else {
          throw new Error(`城市搜寻服务器响应失败，状态码: ${response.status}`);
        }
      } else {
        throw new Error('未输入搜索城市，已取消网络获取。');
      }
    }
    
    // Update badge status to "fetching weather"
    DOM.networkStatusText.textContent = '获取气象数据...';
    
    // 2. Fetch MSL sea-level pressure and temperature from Open-Meteo at location coordinates
    const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=pressure_msl,temperature_2m&timezone=auto`;
    const weatherResponse = await fetch(weatherUrl);
    if (!weatherResponse.ok) {
      throw new Error(`气象服务器响应失败，状态码: ${weatherResponse.status}`);
    }
    const weatherData = await weatherResponse.json();
    
    const pressureHpa = weatherData?.current?.pressure_msl;
    const tempC = weatherData?.current?.temperature_2m;
    
    if (pressureHpa === undefined) {
      throw new Error('未能在返回的气象实况中解析出海平面气压数据');
    }
    
    // Convert sea-level standard pressure to active user units
    const convertedQnh = UnitsConverter.fromHpa(pressureHpa, state.units.pressure);
    DOM.inputRef.value = convertedQnh.toFixed(2);
    
    // Auto-fill temperature optionally if provided
    if (tempC !== undefined) {
      const convertedTemp = UnitsConverter.fromCelsius(tempC, state.units.temp);
      DOM.inputTemp.value = convertedTemp.toFixed(1);
    }
    
    // Update badges & displays
    DOM.networkBadge.className = 'network-badge online';
    DOM.networkStatusText.textContent = '在线';
    
    // Render the climate card
    DOM.weatherDetailsInfo.innerHTML = `
      <div class="weather-city-name"><i data-lucide="map-pin" style="display:inline-block;width:12px;height:12px;margin-right:4px;vertical-align:middle;color:var(--color-primary)"></i>${city || '本地位置'}, ${country_name || '国家'}</div>
      <div class="weather-stats">海平面气压: <span>${pressureHpa.toFixed(1)} hPa</span> | 气温: <span>${tempC.toFixed(1)} °C</span></div>
    `;
    DOM.weatherDetailsCard.style.display = 'flex';
    
  } catch (error) {
    console.error('Network QNH Error:', error);
    alert(`获取网络气压失败: ${error.message}。\n请检查您的网络连接或手动输入数值。`);
    
    DOM.networkBadge.className = 'network-badge';
    DOM.networkStatusText.textContent = '离线';
    DOM.weatherDetailsCard.style.display = 'none';
  } finally {
    // Revert button status
    DOM.btnFetch.classList.remove('loading');
    DOM.btnFetch.disabled = false;
    DOM.btnFetch.innerHTML = `<i data-lucide="cloud-download"></i> 从网络获取 <span style="font-size: 0.75rem; color: var(--text-dimmed); margin-left: 2px; font-weight: normal;">(数据源: Open-Meteo)</span>`;
    if (window.lucide) window.lucide.createIcons();
  }
}

// --- History Log Management ---
function addHistoryRecord(primaryVal, refVal, tempVal, resultVal) {
  const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const pUnit = state.units.pressure;
  const aUnit = state.units.altitude;
  const tUnit = state.units.temp;
  
  const newItem = {
    id: Date.now(),
    timestamp,
    mode: state.mode,
    primaryVal,
    refVal,
    tempVal,
    resultVal,
    units: {
      primary: state.mode === 'P2H' ? pUnit : aUnit,
      ref: pUnit,
      temp: tUnit,
      result: state.mode === 'P2H' ? aUnit : pUnit
    }
  };
  
  // Unshift to place on top
  state.history.unshift(newItem);
  
  // Limit to 20 logs
  if (state.history.length > 20) {
    state.history.pop();
  }
  
  saveHistory();
  renderHistory();
}

function renderHistory() {
  DOM.historyTableBody.innerHTML = '';
  
  if (state.history.length === 0) {
    DOM.historyEmpty.style.display = 'flex';
    return;
  }
  
  DOM.historyEmpty.style.display = 'none';
  
  state.history.forEach(item => {
    const tr = document.createElement('tr');
    tr.style.cursor = 'pointer';
    tr.title = '点击重新载入此数据';
    tr.addEventListener('click', () => loadHistoryItem(item));
    
    const modeBadge = item.mode === 'P2H' 
      ? '<span style="color:var(--color-primary);font-weight:600;">气压→高度</span>' 
      : '<span style="color:var(--color-accent);font-weight:600;">高度→气压</span>';
      
    const tempDisp = item.tempVal !== null 
      ? `${item.tempVal.toFixed(1)}°${item.units.temp}` 
      : '<span style="color:var(--text-dimmed)">无</span>';
      
    tr.innerHTML = `
      <td class="mono">${item.timestamp}</td>
      <td>${modeBadge}</td>
      <td class="mono">${item.primaryVal} ${item.units.primary}</td>
      <td class="mono">${item.refVal} ${item.units.ref}</td>
      <td class="mono">${tempDisp}</td>
      <td class="mono" style="font-weight:700;color:var(--color-primary)">${item.resultVal.toFixed(2)} ${item.units.result}</td>
    `;
    
    DOM.historyTableBody.appendChild(tr);
  });
}

function loadHistoryItem(item) {
  // 1. Revert conversion mode if mismatched
  setMode(item.mode);
  
  // 2. Set units temporarily to match historical item units
  handleUnitChange('pressure', item.units.ref);
  if (item.mode === 'P2H') {
    handleUnitChange('altitude', item.units.result);
  } else {
    handleUnitChange('altitude', item.units.primary);
  }
  handleUnitChange('temp', item.units.temp);
  
  // Synchronize dropdown UI
  DOM.unitPressureSelect.value = state.units.pressure;
  DOM.unitAltitudeSelect.value = state.units.altitude;
  DOM.unitTempSelect.value = state.units.temp;
  
  // 3. Fill values
  DOM.inputPrimary.value = item.primaryVal;
  DOM.inputRef.value = item.refVal;
  DOM.inputTemp.value = item.tempVal !== null ? item.tempVal : '';
  
  // 4. Fill calculated value visual displays
  DOM.resultValue.textContent = item.resultVal.toFixed(2);
  DOM.resultBox.classList.add('highlight');
  DOM.resultValue.classList.add('glow');
  
  // Update Ruler gauge
  const heightM = item.mode === 'P2H' 
    ? UnitsConverter.toMeters(item.resultVal, item.units.result)
    : UnitsConverter.toMeters(item.primaryVal, item.units.primary);
  updateRuler(heightM);
}

function clearHistory() {
  if (confirm('确认清空所有历史计算记录吗？')) {
    state.history = [];
    saveHistory();
    renderHistory();
  }
}

function saveHistory() {
  localStorage.setItem('alti_history_logs', JSON.stringify(state.history));
}

function loadHistory() {
  const data = localStorage.getItem('alti_history_logs');
  if (data) {
    try {
      state.history = JSON.parse(data);
      renderHistory();
    } catch (e) {
      state.history = [];
    }
  }
}
