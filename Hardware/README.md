# Hardware do Projeto

Mantenha neste diretório os artefatos relacionados ao hardware do projeto: circuitos, placas, componentes e estrutura física.

Se o projeto não envolver hardware, apague esta pasta do repositório.

## Estrutura sugerida

* **`/esquematicos`** — Esquemáticos de circuito (KiCad, Eagle, Fritzing, Proteus etc.), com exportação em PDF para consulta.
* **`/pcb`** — Projeto da placa de circuito impresso, incluindo arquivos Gerber, quando houver.
* **`/bom`** — Lista de materiais (BOM) com quantidades, fornecedores e custos.
* **`/datasheets`** — Datasheets e especificações dos componentes principais.
* **`/mecanica`** — Caixa, suporte, modelos 3D e desenhos mecânicos.
* **`/fotos`** — Fotos da montagem e do protótipo (as fotos de divulgação ficam em `/Divulgacao`).

Use apenas as subpastas necessárias e crie outras conforme o projeto.

## O que descrever neste README

* Arquitetura do hardware e diagrama de blocos.
* Principais componentes (microcontroladores, sensores, atuadores, módulos de comunicação) e justificativa de escolha.
* Alimentação, consumo, tensões e correntes de operação.
* Instruções para montar e reproduzir o circuito.
* Custo total estimado.

## Orientações

* Versione o projeto de EDA (arquivos-fonte), mas não os backups e caches das ferramentas (o `.gitignore` do repositório já trata os mais comuns).
* Exporte esquemáticos e PCBs em PDF ou imagem, para visualização direta no GitHub.
* Respeite as licenças de bibliotecas, símbolos e footprints de terceiros.
