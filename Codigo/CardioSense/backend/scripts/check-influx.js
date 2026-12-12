// Teste isolado, sem informações de paciente. Requer permissão de escrita e leitura.
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { InfluxDB, Point } from '@influxdata/influxdb-client';

const { INFLUX_URL: url, INFLUX_TOKEN: token, INFLUX_ORG: org, INFLUX_BUCKET: bucket } = process.env;
if (![url, token, org, bucket].every(Boolean)) throw new Error('Configuração InfluxDB incompleta.');
const id = randomUUID();
const influx = new InfluxDB({ url, token });
const write = influx.getWriteApi(org, bucket, 'ms');
try {
  write.writePoint(new Point('cardiosense_connectivity_test').tag('test_id', id).intField('value', 1).timestamp(new Date()));
  await write.close();
  console.log('Escrita de teste confirmada pelo InfluxDB.');
} catch (error) {
  console.error(`Falha na escrita: HTTP ${error.statusCode || 'indisponível'}.`);
  process.exit(1);
}
try {
  const query = `from(bucket: ${JSON.stringify(bucket)}) |> range(start: -10m) |> filter(fn: (r) => r._measurement == "cardiosense_connectivity_test" and r.test_id == ${JSON.stringify(id)} and r._field == "value") |> limit(n: 1)`;
  const rows = await influx.getQueryApi(org).collectRows(query);
  if (!rows.length) throw new Error('sem resultado');
  console.log('Leitura do registro de teste confirmada.');
} catch (error) {
  console.error(`Leitura não confirmada (HTTP ${error.statusCode || 'indisponível'}); verifique permissão de leitura e disponibilidade.`);
  process.exitCode = 2;
}
