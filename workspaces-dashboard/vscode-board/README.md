# ROADMAP board (extensión de VS Code)

Kanban del ROADMAP en una pestaña, sin servidor. Usa la lógica y la página de `tool/board/` del
AgenticHub abierto. Instalar (una vez, desde esta carpeta):

    npx -y @vscode/vsce package -o roadmap-board.vsix
    code --install-extension roadmap-board.vsix

Después, `Ctrl+Shift+P` → «ROADMAP: abrir tablero». El `.vsix` no se versiona.
