# Hardware

O protótipo usa um ESP32 DevKit, o módulo AD8232 e dois LEDs indicadores. O [diagrama elétrico em PDF](Diagramas/Diagrama_Eletrico_CardioSense.pdf) e o [arquivo SVG](Diagramas/diagrama_eletrico.svg) apresentam as ligações.

| Componente | Quantidade |
| --- | ---: |
| ESP32 DevKit | 1 |
| Módulo AD8232 com cabo e eletrodos | 1 conjunto |
| LED verde | 1 |
| LED vermelho | 1 |
| Resistor de 330 Ω | 2 |
| Protoboard e fios de ligação | Conforme a montagem |
| Alimentação USB por bateria | 1 |

A saída do AD8232 liga ao GPIO36 (VP); LO+ e LO− ligam aos GPIOs 25 e 26. Os LEDs utilizam os GPIOs 12 e 14, com resistores em série. Confira o diagrama e os pinos da placa utilizada.

O circuito é experimental e não possui isolamento médico comprovado. Para testes do sinal, utilize um simulador de ECG.
