# Produção audiovisual via MCP
1. Abra um roteiro, selecione os capítulos e salve a Central de Produção. Os dados precisam estar sincronizados com o servidor.
2. Conecte Claude Code ou Codex usando a configuração MCP original do OpenChatCut (guia de configurações). Use uma sessão não vinculada a um projeto de vídeo.
3. Chame list_script_projects, depois read_chapter_context com scriptId para listar capítulos; repita com chapterId para obter falas, tempos em frames (30 fps), perfil e mídia aprovada/baixada. Metadados não comprovam conteúdo visual.
4. Planeje uma cena por beat; use apenas IDs retornados. Para falta de mídia, proponha uma busca específica e um motion textual. Não invente fatos.
5. Envie submit_chapter_storyboard com contextToken e scenes. A proposta fica separada da edição existente e não recebe aprovação automática.
6. Na Central de Produção, use Importar proposta MCP, revise, aprove e monte o capítulo quando a narração estiver aprovada.
7. Abra a edição resultante. Em nova sessão MCP, use target_project e as ferramentas nativas para motion graphics personalizados, efeitos, trilhas e revisão.
Não é necessário configurar uma segunda API de IA para o fluxo externo; o cliente MCP deve estar instalado, autenticado e conectado. Não exponha o servidor sem proteção.
