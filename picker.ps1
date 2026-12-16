# SPDX-License-Identifier: MIT
param([string]$mode)
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$parent=New-Object System.Windows.Forms.Form
$parent.TopMost=$true
$parent.ShowInTaskbar=$false
$parent.Opacity=0
$parent.Show()
if($mode -eq "folder"){
 $dialog=New-Object System.Windows.Forms.FolderBrowserDialog
 $dialog.ShowNewFolderButton=$false
 if($dialog.ShowDialog($parent) -eq 'OK'){$f=$dialog.SelectedPath}
}else{
 $dialog=New-Object System.Windows.Forms.OpenFileDialog
 $dialog.Filter="EasyEDA Pro / ZIP / Gerber|*.eprj3;*.zip;*.epcb2;*.gko;*.gtl"
 if($mode -eq 'pcb'){$dialog.Filter="PCB / Gerber|*.epcb2;*.gko;*.gtl;*.gbl;*.gm1;*.gbr;*.zip"}
 if($dialog.ShowDialog($parent) -eq 'OK'){$f=$dialog.FileName}
}
if($f){[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($f))}
$dialog.Dispose()
$parent.Dispose()
