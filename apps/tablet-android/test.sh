#!/bin/sh
# Policy checks on the plain JDK: ./test.sh  (JAVA_HOME or the JDK 17 from roboeasy-android-tools)
set -e
cd "$(dirname "$0")"
J="${JAVA_HOME:-/c/Users/LOQ Lenovo/roboeasy-android-tools/jdk/jdk-17.0.21.1+2}/bin"
rm -rf build/policy-test && mkdir -p build/policy-test
"$J/javac" -d build/policy-test app/src/main/java/kz/s7robotics/tablet/Policy.java test/PolicyTest.java
"$J/java" -cp build/policy-test PolicyTest
