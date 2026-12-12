import 'dotenv/config';
import mqtt from 'mqtt';

const client = mqtt.connect({
  protocol: 'mqtts',
  host: process.env.MQTT_HOST,
  port: Number(process.env.MQTT_PORT || 8883),
  username: process.env.MQTT_USER,
  password: process.env.MQTT_PASSWORD,
  clientId: `cardiosense-test-${crypto.randomUUID()}`,
  rejectUnauthorized: true,
});

const gaussian = (x, center, width, amplitude) =>
  amplitude * Math.exp(-0.5 * ((x - center) / width) ** 2);

function sampleAt(sampleIndex) {
  const phase = (sampleIndex % 250) / 250;
  return Math.round(2048
    + gaussian(phase, .18, .025, 100)
    + gaussian(phase, .37, .010, -180)
    + gaussian(phase, .40, .008, 1050)
    + gaussian(phase, .43, .012, -320)
    + gaussian(phase, .68, .055, 260));
}

client.on('connect', async () => {
  const start = Date.now();
  const deviceId = 'cardiosense-mqtt-test';
  const packetCount = process.argv.includes('--continuous') ? Infinity : 12;
  for (let seq = 0; seq < packetCount; seq += 1) {
    const samples = Array.from({ length: 50 }, (_, i) => sampleAt(seq * 50 + i));
    const packet = {
      v: 1, device_id: deviceId, seq, t0_ms: start + seq * 200,
      fs_hz: 250, synthetic: true, lo_plus: false, lo_minus: false, samples,
    };
    await new Promise((resolve, reject) => client.publish(
      `cardiosense/v1/devices/${deviceId}/ecg`,
      JSON.stringify(packet),
      { qos: 0 },
      (error) => error ? reject(error) : resolve(),
    ));
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  console.log('12 pacotes MQTT sinteticos publicados.');
  client.end();
});

client.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
