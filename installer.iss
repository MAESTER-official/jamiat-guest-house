; installer.iss — minimal installer
[Setup]
AppName=Jamiat Guest House
AppVersion=1.6.0
DefaultDirName={pf}\Jamiat Guest House
DefaultGroupName=Jamiat Guest House
OutputBaseFilename=JamiatGuestHouse-Setup
Compression=lzma
SolidCompression=yes
ArchitecturesInstallIn64BitMode=x64

[Files]
Source: "dist\jamiat-guest-house.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\Jamiat Guest House"; Filename: "{app}\jamiat-guest-house.exe"
Name: "{commondesktop}\Jamiat Guest House"; Filename: "{app}\jamiat-guest-house.exe"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a desktop icon"; GroupDescription: "Additional icons:"; Flags: unchecked

[Run]
Filename: "{app}\jamiat-guest-house.exe"; Description: "Launch now"; Flags: nowait postinstall skipifsilent
