#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <math.h>
#include <time.h>
#include <sys/time.h>

#include "config.h"

// Rede corporativa/universitária (WPA2-Enterprise, PEAP): defina WIFI_EAP_IDENTITY em config.h.
#if defined(WIFI_EAP_IDENTITY) && ESP_ARDUINO_VERSION_MAJOR < 3
#include "esp_wpa2.h"
#endif
#ifndef WIFI_EAP_USERNAME
#define WIFI_EAP_USERNAME WIFI_EAP_IDENTITY
#endif

// CardioSense - ESP32 + AD8232 + MQTT/TLS
// AD8232: OUT -> GPIO36 (VP), LO+ -> GPIO25, LO- -> GPIO26.

constexpr uint8_t PIN_ECG = 36;
constexpr uint8_t PIN_LO_PLUS = 25;
constexpr uint8_t PIN_LO_MINUS = 26;
constexpr uint8_t LED_VERDE = 12;
constexpr uint8_t LED_VERMELHO = 14;
constexpr uint32_t LED_DURACAO_MS = 6000;
constexpr uint32_t LED_ARQUIVO_MS = 15000;  // resultado de arquivo: LED aceso por mais tempo
uint32_t ledAte = 0;
bool ledAtivo = false;
bool ledDeArquivo = false;  // resultado de arquivo não depende dos eletrodos

constexpr uint16_t SAMPLE_RATE_HZ = 250;
constexpr uint32_t SAMPLE_INTERVAL_US = 1000000UL / SAMPLE_RATE_HZ;
constexpr size_t SAMPLES_PER_PACKET = 50;  // 200 ms por mensagem
constexpr size_t MQTT_BUFFER_BYTES = 2048;

// Leitura do AD8232. Teste inicialmente com simulador de ECG, sem pessoa conectada.
constexpr bool USE_SYNTHETIC_ECG = false;

WiFiClientSecure tlsClient;
PubSubClient mqtt(tlsClient);

uint16_t samples[SAMPLES_PER_PACKET];
size_t sampleCount = 0;
uint32_t nextSampleUs = 0;
uint32_t sequenceNumber = 0;
uint64_t packetStartMs = 0;

char ecgTopic[96];
char statusTopic[96];
char classificacaoTopic[96];
uint64_t epochMillis();

void apagarLeds() {
  digitalWrite(LED_VERDE, LOW);
  digitalWrite(LED_VERMELHO, LOW);
  ledAtivo = false;
}

// Recebe apenas classificações recentes destinadas a este dispositivo.
void receberMqtt(char* topic, byte* payload, unsigned int length) {
  if (strcmp(topic, classificacaoTopic) != 0 || length == 0 || length >= 64) return;
  char texto[64];
  memcpy(texto, payload, length);
  texto[length] = '\0';
  char* separador = strchr(texto, ':');
  if (!separador) return;
  *separador++ = '\0';
  // Formato: "<normal|anormal>:<epoch ms>" (sensor) ou "<normal|anormal>:<epoch ms>:arquivo" (arquivo).
  char* origem = strchr(separador, ':');
  if (origem) *origem++ = '\0';
  const bool deArquivo = origem && strcmp(origem, "arquivo") == 0;
  const uint64_t enviado = strtoull(separador, nullptr, 10);
  const uint64_t agora = epochMillis();
  Serial.printf("[LED] Comando recebido: %s%s\n", texto, deArquivo ? " (arquivo)" : "");
  if (enviado > agora + 1000 || agora > enviado + 3000) {
    Serial.printf("[LED] Ignorado: relogio diferente do servidor (%lld ms)\n", static_cast<long long>(agora) - static_cast<long long>(enviado));
    return;
  }
  if (!deArquivo && (digitalRead(PIN_LO_PLUS) || digitalRead(PIN_LO_MINUS))) {
    Serial.println("[LED] Ignorado: eletrodos sem contato");
    return;
  }
  apagarLeds();
  if (strcmp(texto, "normal") == 0) digitalWrite(LED_VERDE, HIGH);
  else if (strcmp(texto, "anormal") == 0) digitalWrite(LED_VERMELHO, HIGH);
  else return;
  Serial.printf("[LED] %s%s\n", texto, deArquivo ? " (arquivo)" : "");
  ledAtivo = true;
  ledDeArquivo = deArquivo;
  ledAte = millis() + (deArquivo ? LED_ARQUIVO_MS : LED_DURACAO_MS);
}

uint64_t epochMillis() {
  timeval now;
  gettimeofday(&now, nullptr);
  return static_cast<uint64_t>(now.tv_sec) * 1000ULL + now.tv_usec / 1000;
}

void syncClock() {
  configTime(-3 * 3600, 0, "pool.ntp.org", "time.google.com");
  const uint32_t startedAt = millis();
  while (time(nullptr) < 1700000000 && millis() - startedAt < 15000) {
    delay(200);
  }
  Serial.println(time(nullptr) >= 1700000000 ? "[NTP] Relogio sincronizado." : "[NTP] Sem horario ainda (TLS e envio aguardam).");
}

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;

  WiFi.mode(WIFI_STA);
#if defined(WIFI_EAP_IDENTITY)
  // WPA2-Enterprise (PEAP/MSCHAPv2), como em redes de universidade.
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  WiFi.begin(WIFI_SSID, WPA2_AUTH_PEAP, WIFI_EAP_IDENTITY, WIFI_EAP_USERNAME, WIFI_PASSWORD);
#else
  esp_wifi_sta_wpa2_ent_set_identity((uint8_t*)WIFI_EAP_IDENTITY, strlen(WIFI_EAP_IDENTITY));
  esp_wifi_sta_wpa2_ent_set_username((uint8_t*)WIFI_EAP_USERNAME, strlen(WIFI_EAP_USERNAME));
  esp_wifi_sta_wpa2_ent_set_password((uint8_t*)WIFI_PASSWORD, strlen(WIFI_PASSWORD));
  esp_wifi_sta_wpa2_ent_enable();
  WiFi.begin(WIFI_SSID);
#endif
  Serial.printf("[WiFi] Conectando a \"%s\" (WPA2-Enterprise, usuario %s)", WIFI_SSID, WIFI_EAP_IDENTITY);
#else
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.printf("[WiFi] Conectando a \"%s\"", WIFI_SSID);
#endif
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print('.');
  }
  Serial.printf("\n[WiFi] Conectado. IP %s, sinal %d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
}

void connectMqtt() {
  while (!mqtt.connected()) {
    const bool connected = mqtt.connect(
      DEVICE_ID,
      MQTT_USER,
      MQTT_PASSWORD,
      statusTopic,
      0,
      true,
      "offline"
    );

    if (connected) {
      mqtt.publish(statusTopic, "online", true);
      Serial.printf("[MQTT] Assinando %s: %s\n", classificacaoTopic, mqtt.subscribe(classificacaoTopic) ? "pedido enviado" : "falhou");
      Serial.printf("[MQTT] Conectado a %s:%d. Publicando em %s\n", MQTT_HOST, MQTT_PORT, ecgTopic);
    } else {
      // Codigos do PubSubClient: -4 tempo esgotado, -2 falha de rede/TLS (host, porta, CA ou relogio),
      // 4 usuario/senha incorretos, 5 nao autorizado.
      Serial.printf("[MQTT] Falha ao conectar (codigo %d). Nova tentativa em 2 s.\n", mqtt.state());
      delay(2000);
    }
  }
}
//mostra amplitude do dado 
float gaussian(float x, float center, float width, float amplitude) {
  const float z = (x - center) / width;
  return amplitude * expf(-0.5f * z * z);
}

//mostra o traçado 
uint16_t syntheticEcgSample() {
  // Onda P-QRS-T didatica a 60 bpm. Nao representa um sinal clinico.
  const float phase = fmodf(millis() / 1000.0f, 1.0f);
  float value = 2048.0f;
  value += gaussian(phase, 0.18f, 0.025f, 100.0f);   // P
  value += gaussian(phase, 0.37f, 0.010f, -180.0f);  // Q
  value += gaussian(phase, 0.40f, 0.008f, 1050.0f);  // R
  value += gaussian(phase, 0.43f, 0.012f, -320.0f);  // S
  value += gaussian(phase, 0.68f, 0.055f, 260.0f);   // T
  value += 12.0f * sinf(2.0f * PI * phase);
  return static_cast<uint16_t>(constrain(value, 0.0f, 4095.0f));
}

uint16_t acquireSample() {
  return USE_SYNTHETIC_ECG ? syntheticEcgSample() : analogRead(PIN_ECG);
}

bool publishPacket(bool loPlus, bool loMinus) {
  char payload[MQTT_BUFFER_BYTES];
  int used = snprintf(
    payload,
    sizeof(payload),
    "{\"v\":1,\"device_id\":\"%s\",\"seq\":%lu,\"t0_ms\":%llu,"
    "\"fs_hz\":%u,\"synthetic\":%s,\"lo_plus\":%s,\"lo_minus\":%s,\"samples\":[",
    DEVICE_ID,
    static_cast<unsigned long>(sequenceNumber),
    packetStartMs,
    SAMPLE_RATE_HZ,
    USE_SYNTHETIC_ECG ? "true" : "false",
    loPlus ? "true" : "false",
    loMinus ? "true" : "false"
  );

  if (used < 0 || static_cast<size_t>(used) >= sizeof(payload)) return false;

  for (size_t i = 0; i < SAMPLES_PER_PACKET; ++i) {
    const int written = snprintf(
      payload + used,
      sizeof(payload) - used,
      i + 1 == SAMPLES_PER_PACKET ? "%u]}" : "%u,",
      samples[i]
    );
    if (written < 0 || static_cast<size_t>(used + written) >= sizeof(payload)) return false;
    used += written;
  }

  const bool published = mqtt.publish(ecgTopic, payload, false);
  // Resumo a cada 5 s (25 pacotes): confirma envio e estado dos eletrodos.
  static uint32_t enviados = 0, falhas = 0;
  if (published) ++enviados; else ++falhas;
  if ((enviados + falhas) % 25 == 0) Serial.printf("[ECG] %lu pacotes enviados, %lu falhas. Eletrodos: %s\n", static_cast<unsigned long>(enviados), static_cast<unsigned long>(falhas), (loPlus || loMinus) ? "SOLTOS" : "ok");
  // Uma publicação que falha também conta: o backend pode detectar a lacuna.
  ++sequenceNumber;
  return published;
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.printf("\n[CardioSense] Iniciando dispositivo %s\n", DEVICE_ID);
  pinMode(LED_VERDE, OUTPUT);
  pinMode(LED_VERMELHO, OUTPUT);
  // Teste dos LEDs ao ligar: verde e depois vermelho por 1 s cada. Se não acenderem, confira a ligação.
  Serial.println("[LED] Teste: verde");
  digitalWrite(LED_VERDE, HIGH); delay(1000); digitalWrite(LED_VERDE, LOW);
  Serial.println("[LED] Teste: vermelho");
  digitalWrite(LED_VERMELHO, HIGH); delay(1000); digitalWrite(LED_VERMELHO, LOW);
  apagarLeds();
  pinMode(PIN_LO_PLUS, INPUT);
  pinMode(PIN_LO_MINUS, INPUT);
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_ECG, ADC_11db);

  snprintf(ecgTopic, sizeof(ecgTopic), "cardiosense/v1/devices/%s/ecg", DEVICE_ID);
  snprintf(statusTopic, sizeof(statusTopic), "cardiosense/v1/devices/%s/status", DEVICE_ID);
  snprintf(classificacaoTopic, sizeof(classificacaoTopic), "cardiosense/v1/devices/%s/classification", DEVICE_ID);

  connectWiFi();
  syncClock();

  tlsClient.setCACert(MQTT_ROOT_CA);
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(receberMqtt);
  mqtt.setBufferSize(MQTT_BUFFER_BYTES);
  mqtt.setKeepAlive(30);
  connectMqtt();

  nextSampleUs = micros();
}

void loop() {
  if (ledAtivo && (static_cast<int32_t>(millis() - ledAte) >= 0 || (!ledDeArquivo && (digitalRead(PIN_LO_PLUS) || digitalRead(PIN_LO_MINUS))) || WiFi.status() != WL_CONNECTED || !mqtt.connected())) apagarLeds();
  if (WiFi.status() != WL_CONNECTED || !mqtt.connected()) {
    // Descartar o pacote parcial e sinalizar perda após interrupção de conexão.
    sampleCount = 0;
    ++sequenceNumber;
    if (WiFi.status() != WL_CONNECTED) connectWiFi();
    if (!mqtt.connected()) connectMqtt();
    nextSampleUs = micros();
  }
  // Sem relógio sincronizado não enviamos datas inválidas ao banco.
  if (time(nullptr) < 1700000000) {
    sampleCount = 0;
    syncClock();
    nextSampleUs = micros();
    return;
  }
  mqtt.loop();

  const uint32_t nowUs = micros();
  if (static_cast<int32_t>(nowUs - nextSampleUs) < 0) return;
  if (static_cast<uint32_t>(nowUs - nextSampleUs) > SAMPLE_INTERVAL_US * 2) {
    // Não preencher atrasos lendo várias amostras de uma só vez como se fossem uniformes.
    sampleCount = 0;
    ++sequenceNumber;
    nextSampleUs = nowUs;
  }
  nextSampleUs += SAMPLE_INTERVAL_US;

  if (sampleCount == 0) packetStartMs = epochMillis();
  samples[sampleCount++] = acquireSample();

  if (sampleCount == SAMPLES_PER_PACKET) {
    const bool loPlus = !USE_SYNTHETIC_ECG && digitalRead(PIN_LO_PLUS) == HIGH;
    const bool loMinus = !USE_SYNTHETIC_ECG && digitalRead(PIN_LO_MINUS) == HIGH;
    publishPacket(loPlus, loMinus);
    sampleCount = 0;
  }
}
