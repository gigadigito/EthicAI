# Registro privado do piloto MCP

Copie o modelo para uma planilha privada ou outro registro externo com controle de acesso, histórico de alterações e backup protegido. Restrinja leitura e escrita à equipe responsável. Use uma linha por vigência e credencial, vinculada ao mesmo ID de cliente na renovação. Registre o fuso das datas (preferencialmente UTC) e copie o vencimento exato da emissão.

| ID do cliente | Nome ou organização | Contato voluntário | Plano | ID interno do token | Quota diária | Início UTC | Fim UTC | Estado comercial | Referência externa do pagamento | Renovação |
| --- | --- | --- | --- | ---: | ---: | --- | --- | --- | --- | --- |
| PILOT-001 | Laboratório Exemplo | dev@example.invalid | Developer Beta | 42 | 50 | 2027-01-05T12:00Z | 2027-02-04T12:00Z | Em avaliação | — | A confirmar |
| PILOT-002 | Equipe Fictícia | equipe@example.invalid | Pro Piloto | 43 | 300 | 2027-01-06T12:00Z | 2027-02-05T12:00Z | Exemplo de vigência ativa | REF-FICTICIA-001 | Pendente |

Todos os registros acima são fictícios. Estados sugeridos incluem convidado, em avaliação, ativo, suspenso e encerrado. Registre somente uma referência opaca do provedor externo. Exclua Bearers, hashes, assinaturas, dados de cartão, chaves privadas e cópias de mensagens de entrega. Se houver sobreposição durante a troca, anote o prazo de corte e a confirmação da revogação anterior no histórico privado.
