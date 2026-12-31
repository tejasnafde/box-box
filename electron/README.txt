BOX BOX - test build

A free racing game. It needs no account. It works without the internet, and
looks for a new version when there is one.


WINDOWS
  Installer: run BoxBox-...-setup.exe. Updates put themselves in place.
  Zip: extract it all, then start "Box Box.exe" in the folder.
  The build is not signed yet, so Windows shows "Windows protected your PC".
  Click "More info", then "Run anyway".

MAC
  Take arm64 for an M1 or later, x64 for an Intel Mac. Unpack it and drag
  Box Box to a folder.
  The build is not signed yet, so macOS blocks it the first time. Open it once,
  close the message, then go to System Settings, Privacy & Security, and click
  "Open Anyway".

LINUX (x86_64)
  AppImage: make it executable and start it. It needs FUSE 2 (libfuse2t64).
  tar.gz: unpack it and start ./box-box
  If it says the sandbox helper is not set up, run these two in the folder:
    sudo chown root:root chrome-sandbox
    sudo chmod 4755 chrome-sandbox


KEYS
  Drive       Arrows or W A S D           Controller: left stick and triggers
  Gears       E up, Q down                Controller: RB, LB
  Pause       Esc                         Controller: Menu
  Full screen F11 or Alt+Enter (Mac: Ctrl+Cmd+F)
  Quit        Alt+F4 (Mac: Cmd+Q)


IF SOMETHING IS WRONG
Send us the file box-box.log and say what you did just before. It is in
  Windows   %APPDATA%\Box Box
  Mac       ~/Library/Application Support/Box Box
  Linux     ~/.config/Box Box
Your settings are in the same folder. Delete it to start from nothing.
