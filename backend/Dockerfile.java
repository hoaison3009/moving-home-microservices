# syntax=docker/dockerfile:1.7
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml ./
COPY common/ common/
COPY identity-service/ identity-service/
COPY moving-order-service/ moving-order-service/
COPY pricing-service/ pricing-service/
COPY payment-service/ payment-service/
RUN mvn -B -ntp package
FROM eclipse-temurin:21-jre
ADD --checksum=sha256:7ecffb5fdda5d2e0fd0125abaffa218146a23dc2402d5c7b30cf5a2f2c3ff241 https://repo.maven.apache.org/maven2/io/opentelemetry/javaagent/opentelemetry-javaagent/2.15.0/opentelemetry-javaagent-2.15.0.jar /otel.jar
ARG MODULE
WORKDIR /app
COPY --from=build /src/${MODULE}/target/app.jar app.jar
ENTRYPOINT ["java","-javaagent:/otel.jar","-jar","app.jar"]
