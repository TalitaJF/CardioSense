# Análise da base e da derivação

O treinamento em `ml/prepare_mitbih.py` usa primeiro canal de 100, 101, 106, 109, 200 e 207; teste usa 103, 119, 203 e 208. Auditoria dos cabeçalhos locais confirma MLII no canal 0 de todos os dez. A base original tem exceções em outros registros. Cada trecho de referência tem 2 s, centrado em anotação, e é reamostrado a 250 Hz; a entrada contínua pode ter outro alinhamento, filtro, polaridade e ganho.

Os 80 protótipos têm 40 por rótulo e, neste recorte específico, 40 por sexo registrado. Isso não significa representatividade: há apenas seis registros no treino e quatro no teste; alguns pacientes contribuem apenas para uma das classes. O teste não basta para demonstrar desempenho por sexo ou idade. O sistema não seleciona modelos pelo sexo. Antes de alterar isso, é necessário avaliar por indivíduo, classe e subgrupos com intervalos de incerteza e mais dados apropriados. Sexo registrado no dataset não deve ser confundido automaticamente com identidade de gênero.

Não existe modelo validado para o AD8232 nem para pessoas. Dados simulados em entrada física só são classificáveis com `CLASSIFY_SENSOR_SIMULATOR=true`. Isso não garante qualidade ou segurança nem transforma o resultado em diagnóstico.

## Configuração experimental

Usar simulador de ECG, com configuração que apresente uma derivação II (ou sinal equivalente à MLII) nas duas entradas diferenciais RA/LA, seguindo o manual do simulador para a referência RL. As etiquetas dos fios indicam entradas do módulo e não determinam por si só a derivação. Não presumir que o terminal RL possa ser conectado diretamente ao terra de uma fonte de rede. Conferir resposta do filtro, polaridade, ganho, saturação, relógio e perdas de amostra. O simulador deve ser compatível com o circuito e suas instruções de isolamento devem ser seguidas.

Fontes: https://physionet.org/physiobank/database/html/mitdbdir/intro.htm ; https://www.analog.com/media/en/technical-documentation/user-guides/ad8232-evalz_ug-514.pdf
