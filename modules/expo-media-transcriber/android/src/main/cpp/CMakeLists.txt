cmake_minimum_required(VERSION 3.22.1)
project(ripit_cactus LANGUAGES C CXX)

add_library(cactus_static STATIC IMPORTED)
set_target_properties(cactus_static PROPERTIES
    IMPORTED_LOCATION "${CMAKE_CURRENT_SOURCE_DIR}/${ANDROID_ABI}/libcactus.a"
)

add_library(ripit_cactus SHARED
    cactus_jni.cpp
)

target_include_directories(ripit_cactus PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}"
)

target_compile_options(ripit_cactus PRIVATE
    -std=c++17
    -O2
    -fexceptions
)

find_library(LOG_LIB log)

target_link_libraries(ripit_cactus
    cactus_static
    ${LOG_LIB}
    m
    dl
)
