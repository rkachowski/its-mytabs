add_executable(ptb2gp ptb2gp.cpp ../app/caret.cpp ../app/viewoptions.cpp)
target_include_directories(ptb2gp PRIVATE ${CMAKE_SOURCE_DIR}/source)
target_compile_features(ptb2gp PRIVATE cxx_std_20)
target_link_libraries(ptb2gp PRIVATE pteformats minizip::minizip pugixml::pugixml)
