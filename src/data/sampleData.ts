import type { MachineTelemetry, TimeSeriesPoint } from '../types/maintenance';
import { evaluateMachineSensors } from '../utils/diagnosticsEngine';

interface RawSampleSeed {
  id: string;
  name: string;
  type: string;
  location: string;
  temperature: number;
  vibration: number;
  pressure: number;
  rotationalSpeed: number;
  operatingHours: number;
  lastMaintenanceDate: string;
  lastUpdated: string;
  thresholds: MachineTelemetry['thresholds'];
}

const SAMPLE_MACHINE_SEEDS: RawSampleSeed[] = [
  {
    id: 'CNC-104',
    name: '5-Axis CNC Spindle A',
    type: 'CNC Machining Center',
    location: 'Bay A · Line 1',
    temperature: 94.6,
    vibration: 8.4,
    pressure: 6.4,
    rotationalSpeed: 3560,
    operatingHours: 6420,
    lastMaintenanceDate: '2026-08-14',
    lastUpdated: '10:42 UTC',
    thresholds: {
      temperatureWarn: 78,
      temperatureCrit: 90,
      vibrationWarn: 4.5,
      vibrationCrit: 7.1,
      pressureMin: 5.0,
      pressureMax: 8.5,
      rpmNominal: 3600,
      rpmTolerancePct: 10,
    },
  },
  {
    id: 'CMP-201',
    name: 'Rotary Screw Compressor 01',
    type: 'Air Compressor',
    location: 'Utility Wing · East',
    temperature: 91.2,
    vibration: 5.2,
    pressure: 11.4,
    rotationalSpeed: 1790,
    operatingHours: 7180,
    lastMaintenanceDate: '2026-07-29',
    lastUpdated: '10:41 UTC',
    thresholds: {
      temperatureWarn: 80,
      temperatureCrit: 90,
      vibrationWarn: 4.5,
      vibrationCrit: 7.5,
      pressureMin: 6.0,
      pressureMax: 9.2,
      rpmNominal: 1800,
      rpmTolerancePct: 10,
    },
  },
  {
    id: 'PMP-308',
    name: 'High-Head Centrifugal Pump',
    type: 'Centrifugal Pump',
    location: 'Bay B · Coolant Loop',
    temperature: 71.4,
    vibration: 5.6,
    pressure: 3.9,
    rotationalSpeed: 1765,
    operatingHours: 5110,
    lastMaintenanceDate: '2026-09-22',
    lastUpdated: '10:42 UTC',
    thresholds: {
      temperatureWarn: 76,
      temperatureCrit: 88,
      vibrationWarn: 4.5,
      vibrationCrit: 7.1,
      pressureMin: 4.8,
      pressureMax: 8.2,
      rpmNominal: 1800,
      rpmTolerancePct: 10,
    },
  },
  {
    id: 'GBX-412',
    name: 'Extruder Reduction Gearbox',
    type: 'Helical Gearbox',
    location: 'Bay C · Extrusion 2',
    temperature: 83.5,
    vibration: 3.9,
    pressure: 5.8,
    rotationalSpeed: 1475,
    operatingHours: 5890,
    lastMaintenanceDate: '2026-09-05',
    lastUpdated: '10:40 UTC',
    thresholds: {
      temperatureWarn: 78,
      temperatureCrit: 92,
      vibrationWarn: 4.5,
      vibrationCrit: 7.2,
      pressureMin: 4.5,
      pressureMax: 8.0,
      rpmNominal: 1500,
      rpmTolerancePct: 10,
    },
  },
  {
    id: 'HYD-505',
    name: 'Hydraulic Stamping Press B',
    type: 'Hydraulic Press',
    location: 'Bay A · Line 3',
    temperature: 68.2,
    vibration: 4.9,
    pressure: 8.6,
    rotationalSpeed: 1185,
    operatingHours: 4320,
    lastMaintenanceDate: '2026-10-12',
    lastUpdated: '10:42 UTC',
    thresholds: {
      temperatureWarn: 75,
      temperatureCrit: 88,
      vibrationWarn: 4.5,
      vibrationCrit: 7.0,
      pressureMin: 5.5,
      pressureMax: 9.8,
      rpmNominal: 1200,
      rpmTolerancePct: 10,
    },
  },
  {
    id: 'TRB-118',
    name: 'Steam Recovery Turbine 2',
    type: 'Industrial Turbine',
    location: 'Power House · North',
    temperature: 66.8,
    vibration: 2.1,
    pressure: 7.4,
    rotationalSpeed: 3005,
    operatingHours: 4860,
    lastMaintenanceDate: '2026-10-28',
    lastUpdated: '10:42 UTC',
    thresholds: {
      temperatureWarn: 82,
      temperatureCrit: 95,
      vibrationWarn: 4.0,
      vibrationCrit: 6.8,
      pressureMin: 5.5,
      pressureMax: 9.5,
      rpmNominal: 3000,
      rpmTolerancePct: 8,
    },
  },
  {
    id: 'BLW-209',
    name: 'Induced Draft Fan Blower',
    type: 'Centrifugal Blower',
    location: 'Utility Wing · West',
    temperature: 54.3,
    vibration: 1.9,
    pressure: 6.1,
    rotationalSpeed: 1490,
    operatingHours: 3120,
    lastMaintenanceDate: '2026-11-04',
    lastUpdated: '10:41 UTC',
    thresholds: {
      temperatureWarn: 74,
      temperatureCrit: 86,
      vibrationWarn: 4.5,
      vibrationCrit: 7.1,
      pressureMin: 4.5,
      pressureMax: 8.5,
      rpmNominal: 1500,
      rpmTolerancePct: 10,
    },
  },
  {
    id: 'CNC-109',
    name: 'Precision Turning Lathe C',
    type: 'CNC Lathe',
    location: 'Bay A · Line 2',
    temperature: 58.7,
    vibration: 2.3,
    pressure: 6.8,
    rotationalSpeed: 2410,
    operatingHours: 2940,
    lastMaintenanceDate: '2026-11-11',
    lastUpdated: '10:42 UTC',
    thresholds: {
      temperatureWarn: 76,
      temperatureCrit: 88,
      vibrationWarn: 4.2,
      vibrationCrit: 6.8,
      pressureMin: 5.0,
      pressureMax: 8.5,
      rpmNominal: 2400,
      rpmTolerancePct: 10,
    },
  },
  {
    id: 'CHL-602',
    name: 'Process Glycol Chiller 02',
    type: 'Industrial Chiller',
    location: 'Utility Wing · South',
    temperature: 49.5,
    vibration: 1.6,
    pressure: 7.1,
    rotationalSpeed: 1795,
    operatingHours: 5340,
    lastMaintenanceDate: '2026-10-01',
    lastUpdated: '10:40 UTC',
    thresholds: {
      temperatureWarn: 72,
      temperatureCrit: 84,
      vibrationWarn: 4.2,
      vibrationCrit: 6.8,
      pressureMin: 5.0,
      pressureMax: 9.0,
      rpmNominal: 1800,
      rpmTolerancePct: 10,
    },
  },
  {
    id: 'CNV-715',
    name: 'Main Assembly Drive Motor',
    type: 'Induction Motor',
    location: 'Bay D · Packaging',
    temperature: 61.1,
    vibration: 2.6,
    pressure: 5.9,
    rotationalSpeed: 1505,
    operatingHours: 3880,
    lastMaintenanceDate: '2026-10-19',
    lastUpdated: '10:42 UTC',
    thresholds: {
      temperatureWarn: 76,
      temperatureCrit: 88,
      vibrationWarn: 4.5,
      vibrationCrit: 7.1,
      pressureMin: 4.5,
      pressureMax: 8.0,
      rpmNominal: 1500,
      rpmTolerancePct: 10,
    },
  },
  {
    id: 'PMP-314',
    name: 'Boiler Feedwater Pump B',
    type: 'Multistage Pump',
    location: 'Power House · South',
    temperature: 63.9,
    vibration: 2.8,
    pressure: 7.8,
    rotationalSpeed: 2985,
    operatingHours: 4620,
    lastMaintenanceDate: '2026-10-25',
    lastUpdated: '10:41 UTC',
    thresholds: {
      temperatureWarn: 80,
      temperatureCrit: 92,
      vibrationWarn: 4.5,
      vibrationCrit: 7.1,
      pressureMin: 5.5,
      pressureMax: 9.5,
      rpmNominal: 3000,
      rpmTolerancePct: 8,
    },
  },
  {
    id: 'CMP-204',
    name: 'Auxiliary Air Compressor 04',
    type: 'Air Compressor',
    location: 'Bay B · Pneumatic Hub',
    temperature: 64.4,
    vibration: 2.4,
    pressure: 7.5,
    rotationalSpeed: 1810,
    operatingHours: 2410,
    lastMaintenanceDate: '2026-11-18',
    lastUpdated: '10:42 UTC',
    thresholds: {
      temperatureWarn: 80,
      temperatureCrit: 90,
      vibrationWarn: 4.5,
      vibrationCrit: 7.5,
      pressureMin: 6.0,
      pressureMax: 9.2,
      rpmNominal: 1800,
      rpmTolerancePct: 10,
    },
  },
];

export const INITIAL_MACHINES: MachineTelemetry[] = SAMPLE_MACHINE_SEEDS.map((seed) => {
  const evaluated = evaluateMachineSensors(seed);
  return {
    ...seed,
    status: evaluated.status,
    healthIndex: evaluated.healthIndex,
    source: 'sample',
  };
});

export const FLEET_SENSOR_TREND_24H: TimeSeriesPoint[] = [
  { timestamp: '00:00', temperature: 63.2, vibration: 2.9, pressure: 6.8, rotationalSpeed: 1960 },
  { timestamp: '02:00', temperature: 64.0, vibration: 3.0, pressure: 6.9, rotationalSpeed: 1975 },
  { timestamp: '04:00', temperature: 64.8, vibration: 3.1, pressure: 6.8, rotationalSpeed: 1980 },
  { timestamp: '06:00', temperature: 66.1, vibration: 3.3, pressure: 7.0, rotationalSpeed: 2010 },
  { timestamp: '08:00', temperature: 68.4, vibration: 3.6, pressure: 7.1, rotationalSpeed: 2040 },
  { timestamp: '10:00', temperature: 70.1, vibration: 3.9, pressure: 7.0, rotationalSpeed: 2055 },
  { timestamp: '12:00', temperature: 71.8, vibration: 4.1, pressure: 6.9, rotationalSpeed: 2060 },
  { timestamp: '14:00', temperature: 71.2, vibration: 4.0, pressure: 7.0, rotationalSpeed: 2045 },
  { timestamp: '16:00', temperature: 72.6, vibration: 4.3, pressure: 7.2, rotationalSpeed: 2050 },
  { timestamp: '18:00', temperature: 73.4, vibration: 4.4, pressure: 7.1, rotationalSpeed: 2035 },
  { timestamp: '20:00', temperature: 72.1, vibration: 4.2, pressure: 7.0, rotationalSpeed: 2020 },
  { timestamp: '22:00', temperature: 70.9, vibration: 3.9, pressure: 6.9, rotationalSpeed: 2015 },
];

export function buildMachineTimeSeries(machine: MachineTelemetry): TimeSeriesPoint[] {
  const offsets = [-0.12, -0.1, -0.08, -0.07, -0.05, -0.04, -0.03, -0.02, -0.01, 0.0, 0.01, 0];
  const labels = ['00:00', '02:00', '04:00', '06:00', '08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00', '22:00'];
  const factor = machine.status === 'critical' ? 1.6 : machine.status === 'attention' ? 1.15 : 0.4;

  return labels.map((timestamp, i) => {
    const wave = offsets[i] * factor;
    return {
      timestamp,
      temperature: Number((machine.temperature * (1 + wave)).toFixed(1)),
      vibration: Number(Math.max(0.4, machine.vibration * (1 + wave * 1.4)).toFixed(2)),
      pressure: Number(Math.max(1.0, machine.pressure * (1 + wave * 0.5)).toFixed(2)),
      rotationalSpeed: Math.round(machine.rotationalSpeed * (1 + wave * 0.2)),
    };
  });
}

export const SAMPLE_CSV_TEMPLATE = `machine_id,machine_name,machine_type,location,temperature,vibration,pressure,rotational_speed
CNC-210,Vertical Milling Center 4,CNC Machining Center,Bay A · Line 4,88.4,6.8,6.5,3520
PMP-415,Cooling Tower Supply Pump,Centrifugal Pump,Bay B · Utility,62.3,2.2,6.9,1790
CMP-302,Plant Air Compressor 02,Air Compressor,Utility Wing · North,93.1,7.8,10.6,1785
GBX-501,Conveyor Primary Gearbox,Helical Gearbox,Bay D · Line 1,79.8,4.7,5.4,1485
BLW-310,Exhaust Scrubber Blower,Centrifugal Blower,Bay C · Exhaust,57.1,1.8,6.2,1500
`;
