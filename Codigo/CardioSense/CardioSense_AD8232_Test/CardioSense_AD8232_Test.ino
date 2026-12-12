// CardioSense - teste inicial do AD8232 com ESP32
// Ligacoes:
// AD8232 3.3V   -> ESP32 3V3
// AD8232 GND    -> ESP32 GND
// AD8232 OUTPUT -> ESP32 VP / GPIO36
// AD8232 LO+    -> ESP32 GPIO25
// AD8232 LO-    -> ESP32 GPIO26

constexpr uint8_t PIN_ECG = 36;
constexpr uint8_t PIN_LO_PLUS = 25;
constexpr uint8_t PIN_LO_MINUS = 26;

constexpr uint32_t TAXA_AMOSTRAGEM_HZ = 250;
constexpr uint32_t INTERVALO_US = 1000000UL / TAXA_AMOSTRAGEM_HZ;

uint32_t proximaAmostraUs = 0;

void setup() {
  Serial.begin(115200);

  pinMode(PIN_LO_PLUS, INPUT);
  pinMode(PIN_LO_MINUS, INPUT);

  analogReadResolution(12);
  analogSetPinAttenuation(PIN_ECG, ADC_11db);

  proximaAmostraUs = micros();
}

void loop() {
  const uint32_t agoraUs = micros();

  if (static_cast<int32_t>(agoraUs - proximaAmostraUs) < 0) {
    return;
  }

  proximaAmostraUs += INTERVALO_US;

  const int ecg = analogRead(PIN_ECG);
  const bool loPlus = digitalRead(PIN_LO_PLUS) == HIGH;
  const bool loMinus = digitalRead(PIN_LO_MINUS) == HIGH;

  // Formato reconhecido pelo Serial Plotter do Arduino IDE.
  // Os sinais LO sao multiplicados para aparecerem na mesma escala do ADC.
  Serial.print("ECG:");
  Serial.print(ecg);
  Serial.print("\tLO_PLUS:");
  Serial.print(loPlus ? 4095 : 0);
  Serial.print("\tLO_MINUS:");
  Serial.println(loMinus ? 4095 : 0);
}
