@echo off
rem owldex-impl: distribution.no-setup
rem owldex-impl: distribution.platforms
rem owldex-impl: distribution.verified-download
rem Windows launcher. Works in the same order as the sh script "owlcast"; see its comments.
rem Keep the lines above :download in ASCII. Other lines are UTF-8, and are read after chcp 65001.
rem Without a console chcp fails, and a Japanese character may swallow the next one.
rem So never put a variable or a quote on the same line as Japanese text.
setlocal EnableExtensions DisableDelayedExpansion
call :find_here
set "base="
for /f "usebackq delims=" %%l in ("%here%release.txt") do if not defined base set "base=%%l"
for %%v in ("%base%") do set "version=%%~nxv"
set "file=owlcast-windows-x86_64.exe"
set "dir=%LOCALAPPDATA%\owlcast\bin\%version%"
set "exe=%dir%\%file%"
if not exist "%exe%" call :fetch || exit /b 1
"%exe%" %*
exit /b %errorlevel%

rem %~dp0 is wrong outside a subroutine when the script is called with quotes through PATH
:find_here
set "here=%~dp0"
exit /b

:fetch
for /f "tokens=2 delims=:." %%c in ('chcp') do set "codepage=%%c"
chcp 65001 >nul
call :download
set "result=%errorlevel%"
chcp %codepage% >nul 2>nul
exit /b %result%

:download
set "cpu=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "cpu=%PROCESSOR_ARCHITEW6432%"
set "want="
for /f "usebackq tokens=1,2" %%a in ("%here%release.txt") do if "%%b"=="%file%" set "want=%%a"
if /i not "%cpu%"=="AMD64" set "want="
if not defined want (
  >&2 echo owlcast が対応していない環境です：
  >&2 echo   Windows %cpu%
  >&2 echo 対応しているのは、Linux（glibc 2.34 以降）と macOS の x86_64 と arm64、Windows の x64 です。
  exit /b 1
)
if "%want:0=%"=="" (
  >&2 echo owlcast には、まだリリースがありません。次のファイルが仮の値です：
  >&2 echo   "%here%release.txt"
  exit /b 1
)

if not exist "%dir%" md "%dir%"
rem 同時に起動すると random が同じ値になるので、作れたフォルダだけを使う
:make_part
set "part=%dir%\.part-%random%"
md "%part%" 2>nul && goto made_part
if exist "%part%" goto make_part
>&2 echo owlcast を置く場所を作れませんでした：
>&2 echo   "%part%"
exit /b 1
:made_part
set "url=%base%/%file%"
>&2 echo 次のバージョンの owlcast を取得しています。初めて使うときだけです：
>&2 echo   %version%
rem curl と certutil に日本語のパスを渡さずに済むよう、中に移ってから呼ぶ
pushd "%part%"
call :download_file
set "result=%errorlevel%"
popd
rem ほかの owlcast が先に置いて起動していると、置き換えられない。中身は同じなので、それを使う
if "%result%"=="0" if not exist "%exe%" move /y "%part%\%file%" "%exe%" >nul 2>nul
rd /s /q "%part%"
if not "%result%"=="0" exit /b 1
if exist "%exe%" (
  rem 前のバージョンを消す。動いている途中のものは消せずに残り、次に取得したときに消える
  for /d %%d in ("%LOCALAPPDATA%\owlcast\bin\*") do if /i not "%%~nxd"=="%version%" del /q "%%d\%file%" >nul 2>nul
  exit /b 0
)
>&2 echo owlcast を置けませんでした：
>&2 echo   "%exe%"
exit /b 1

:download_file
curl.exe -fsSL -o "%file%" "%url%" 2>error || call :download_with_gh || (
  >&2 echo owlcast を取得できませんでした：
  >&2 echo   %url%
  >&2 type error
  exit /b 1
)
set "got="
for /f "skip=1 delims=" %%h in ('certutil -hashfile "%file%" SHA256') do if not defined got set "got=%%h"
if defined got set "got=%got: =%"
if /i "%got%"=="%want%" exit /b 0
>&2 echo 取得したもののチェックサムが合わないため、消しました：
>&2 echo   %url%
>&2 echo 期待：
>&2 echo   %want%
>&2 echo 実際：
>&2 echo   %got%
exit /b 1

:download_with_gh
for /f "tokens=2-4 delims=/" %%a in ("%base%") do set "repo=%%a/%%b/%%c"
call gh release download %version% --repo %repo% --pattern %file% --output %file% --clobber >nul 2>nul
exit /b %errorlevel%
