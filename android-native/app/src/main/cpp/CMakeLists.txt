cmake_minimum_required(VERSION 3.22.1)
project("learnix_core" LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_library(
    learnix_core
    SHARED
    learnix_core.cpp
)

# Hardened release compiler flags: strip symbols, hide visibility, omit frame pointers, dead-code elimination
target_compile_options(learnix_core PRIVATE
    -O3
    -fvisibility=hidden
    -fvisibility-inlines-hidden
    -ffunction-sections
    -fdata-sections
    -fomit-frame-pointer
    -fno-rtti
    -fno-exceptions
    -fstack-protector-strong
    -D_FORTIFY_SOURCE=2
)

target_link_options(learnix_core PRIVATE
    -Wl,--gc-sections
    -Wl,--exclude-libs,ALL
    -Wl,--strip-all
    -Wl,-z,relro
    -Wl,-z,now
)

find_library(log-lib log)

target_link_libraries(
    learnix_core
    ${log-lib}
)
