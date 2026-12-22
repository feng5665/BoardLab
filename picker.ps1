# SPDX-License-Identifier: MIT
param([string]$mode)
$ErrorActionPreference = 'Stop'
# Source checkout without the compiled launcher. Keep one native picker implementation.
$source = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'Launcher.cs') -Raw -Encoding UTF8
Add-Type -TypeDefinition $source -ReferencedAssemblies System.Windows.Forms,System.Drawing
$file = [BoardLabPicker]::Pick($mode)
if ($file) { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($file)) }
