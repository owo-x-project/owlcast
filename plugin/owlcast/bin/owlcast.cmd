@echo off
rem owldex-impl: distribution.no-setup
rem owldex-impl: distribution.node
rem owldex-impl: distribution.platforms
rem owldex-impl: distribution.verified-download
rem Windows launcher. Works in the same order as the sh script "owlcast"; see its comments.
rem Keep the lines above :no_release in ASCII. Other lines are UTF-8, and are read after chcp 65001.
rem Without a console chcp fails, and a Japanese character may swallow the next one.
rem So never put a variable or a quote on the same line as Japanese text.
setlocal EnableExtensions DisableDelayedExpansion
call :find_here
set "main=%here%owlcast.mjs"
if not exist "%main%" call :in_utf8 :no_release & exit /b 1

set "base="
for /f "usebackq delims=" %%l in ("%here%node.txt") do if not defined base set "base=%%l"
for %%v in ("%base%") do set "version=%%~nxv"
set "cache=%LOCALAPPDATA%\owlcast"
set "dir=%cache%\node\%version%"
set "cpu=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "cpu=%PROCESSOR_ARCHITEW6432%"
if /i "%cpu%"=="AMD64" set "cpu=x64"
if /i "%cpu%"=="ARM64" set "cpu=arm64"
set "install="
if "%~1"=="install-node" set "install=1"
if exist "%cache%\bin" rd /s /q "%cache%\bin" >nul 2>nul

rem "where" searches the current directory first, so move to our own. It also lists files that
rem cmd cannot run, such as a sh script without an extension
set "node="
pushd "%here%"
for /f "delims=" %%n in ('%SystemRoot%\System32\where.exe node 2^>nul') do call :pick "%%n" "%%~xn"
popd
if defined node call :usable "%node%" && goto found
set "node=%dir%\node.exe"
call :usable "%node%" && goto found
call :in_utf8 :fetch || exit /b 1

:found
if defined install (
  call :in_utf8 :installed
  exit /b 0
)
rem The names of environment variables are case-insensitive, so NO_PROXY also covers no_proxy
set "NODE_USE_ENV_PROXY=1"
if not defined NO_PROXY (
  set "NO_PROXY=127.0.0.1"
) else if not "%NO_PROXY%"=="*" set "NO_PROXY=%NO_PROXY%,127.0.0.1"
for %%p in (HTTP_PROXY HTTPS_PROXY) do call :proxy %%p
rem call would expand percent signs and carets in the arguments again, so use it only for batch files
if /i "%node:~-4%"==".exe" (
  "%node%" "%main%" %*
) else (
  call "%node%" "%main%" %*
)
exit /b %errorlevel%

rem %~dp0 is wrong outside a subroutine when the script is called with quotes through PATH
:find_here
set "here=%~dp0"
exit /b

:pick
if defined node exit /b
for %%e in (.exe .cmd .bat) do if /i "%~2"=="%%e" set "node=%~1"
exit /b

rem The outer quotes are escaped so that %~1 stays quoted. Otherwise a parenthesis in it ends the "for"
:usable
if not exist "%~1" exit /b 1
for /f "tokens=1-4 delims=. " %%a in ('^""%~1" -p "process.versions.node + ' ' + process.arch" 2^>nul ^<nul^"') do if "%%d"=="%cpu%" (
  if %%a geq 24 exit /b 0
  if %%a equ 22 if %%b geq 21 exit /b 0
)
exit /b 1

rem Node.js cannot even start with a proxy it cannot read. Add http:// as curl does, or hide other kinds
:proxy
call set "value=%%%1%%"
if not defined value exit /b
if /i "%value:~0,7%"=="http://" exit /b
if /i "%value:~0,8%"=="https://" exit /b
if not "%value:://=%"=="%value%" (set "NODE_USE_ENV_PROXY=") else set "%1=http://%value%"
exit /b

:in_utf8
for /f "tokens=2 delims=:." %%c in ('chcp') do set "codepage=%%c"
chcp 65001 >nul
call %1
set "result=%errorlevel%"
chcp %codepage% >nul 2>nul
exit /b %result%

:no_release
>&2 echo owlcast には、まだリリースがありません。次のファイルがありません：
>&2 echo   "%main%"
exit /b 1

:installed
echo Node.js を使えます：
echo   "%node%"
exit /b 0

:fetch
set "name=node-%version%-win-%cpu%"
set "file=%name%.zip"
set "want="
for /f "usebackq tokens=1,2" %%a in ("%here%node.txt") do if "%%b"=="%file%" set "want=%%a"
if not defined want (
  >&2 echo 使える Node.js がなく、取得もできない、対応していない環境です：
  >&2 echo   Windows %cpu%
  >&2 echo 対応しているのは、Linux（glibc 2.28 以降。声を作るには 2.34 以降）と macOS の x86_64 と arm64、Windows の x64 です。
  >&2 echo 人が自分で Node.js を入れれば、check と shot は使えることがあります。
  exit /b 1
)
set "agreed=%install%"
for /d %%d in ("%cache%\node\v*") do if exist "%%d\node.exe" set "agreed=1"
if not defined agreed (
  >&2 type "%here%install-node.txt"
  if not exist "%cache%\voicevox" >&2 type "%here%voicevox.txt"
  exit /b 1
)

if not exist "%dir%" md "%dir%"
rem 同時に起動すると random が同じ値になるので、作れたフォルダだけを使う
:make_part
set "part=%dir%\.part-%random%"
md "%part%" 2>nul && goto made_part
if exist "%part%" goto make_part
>&2 echo Node.js を置く場所を作れませんでした：
>&2 echo   "%part%"
exit /b 1
:made_part
set "url=%base%/%file%"
>&2 echo 次のバージョンの Node.js を取得しています：
>&2 echo   %version%
rem curl、certutil、tar に日本語のパスを渡さずに済むよう、中に移ってから呼ぶ
pushd "%part%"
call :download
set "result=%errorlevel%"
popd
rem ほかの owlcast が先に置いて起動していると、置き換えられない。中身は同じなので、それを使う
if "%result%"=="0" for %%f in (LICENSE node.exe) do move /y "%part%\%name%\%%f" "%dir%\%%f" >nul 2>nul
rd /s /q "%part%"
if not "%result%"=="0" exit /b 1
call :usable "%node%" || (
  >&2 echo Node.js を置けませんでした：
  >&2 echo   "%node%"
  exit /b 1
)
rem 前の版を消す。動いている途中のものは消せずに残り、次に取得したときに消える
for /d %%d in ("%cache%\node\v*") do if /i not "%%~nxd"=="%version%" del /q "%%d\node.exe" "%%d\LICENSE" >nul 2>nul
exit /b 0

:download
curl.exe -fsSL -o "%file%" "%url%" 2>error || (
  >&2 echo Node.js を取得できませんでした：
  >&2 echo   %url%
  >&2 type error
  exit /b 1
)
set "got="
for /f "skip=1 delims=" %%h in ('certutil -hashfile "%file%" SHA256') do if not defined got set "got=%%h"
if defined got set "got=%got: =%"
if /i not "%got%"=="%want%" (
  >&2 echo 取得したもののチェックサムが合わないため、消しました：
  >&2 echo   %url%
  >&2 echo 期待：
  >&2 echo   %want%
  >&2 echo 実際：
  >&2 echo   %got%
  exit /b 1
)
"%SystemRoot%\System32\tar.exe" -xf "%file%" "%name%/node.exe" "%name%/LICENSE"
call :usable "%name%\node.exe" && exit /b 0
>&2 echo 取得した Node.js が、このパソコンで動きません：
>&2 echo   %url%
exit /b 1
