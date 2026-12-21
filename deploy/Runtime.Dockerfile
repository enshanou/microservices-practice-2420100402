FROM eclipse-temurin:25.0.4.1_1-jre
WORKDIR /app
RUN groupadd --system app && useradd --system --create-home --gid app app && install -d -o app -g app /app/media
COPY --chown=app:app *.jar /app/app.jar
USER app
ENTRYPOINT ["java","-jar","/app/app.jar"]
