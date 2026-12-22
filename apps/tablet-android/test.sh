#!/bin/sh
# Policy checks on the plain JDK: ./test.sh  (JAVA_HOME or the JDK 17 from roboeasy-android-tools)
set -e
cd "$(dirname "$0")"
J="${JAVA_HOME:-/c/Users/LOQ Lenovo/roboeasy-android-tools/jdk/jdk-17.0.21.1+2}/bin"
rm -rf build/policy-test && mkdir -p build/policy-test
S=app/src/main/java/kz/s7robotics/tablet
"$J/javac" -encoding UTF-8 -d build/policy-test $S/Policy.java $S/Site.java $S/ClassSocket.java test/PolicyTest.java test/SocketTest.java
"$J/java" -cp build/policy-test PolicyTest
"$J/java" -cp build/policy-test SocketTest
